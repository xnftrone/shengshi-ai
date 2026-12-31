"""Failure and retry paths with synthetic images, vectors and local model doubles."""
import asyncio
import io
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import httpx
import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image


class InferenceRecoveryTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch('os.environ', dict(os.environ, ZHIJUE_DATA_DIR=str(root))))
        self.enterContext(patch.object(sys, 'path', [str(Path(__file__).resolve().parents[1]), *sys.path]))
        from app import workshop
        self.enterContext(patch.object(workshop, 'DATA_ROOT', root))
        self.enterContext(patch.object(workshop, 'WORK_ROOT', root / 'workshops'))

    def test_llm_retry_clears_health_error(self):
        from app import llm
        model = Mock()
        model.create_chat_completion.side_effect = [
            RuntimeError('native error'),
            {'choices': [{'message': {'content': '回答'}}]},
        ]
        runtime = Mock()
        runtime.Llama.side_effect = [OSError('private model path'), model]
        with patch.dict(sys.modules, llama_cpp=runtime), patch.object(llm, '_model', None), \
                patch.object(llm, '_load_error', None):
            self.assertIsNone(llm.generate('一'))
            self.assertTrue(llm.status()['error'])
            self.assertNotIn('private', llm.status()['error'])
            self.assertIsNone(llm.generate('二'))
            self.assertTrue(llm.status()['loaded'])
            self.assertTrue(llm.status()['error'])
            self.assertEqual(llm.generate('三'), '回答')
            self.assertIsNone(llm.status()['error'])
            self.assertEqual(runtime.Llama.call_count, 2)

    def test_tokenizer_error_falls_back_but_context_limit_is_reported(self):
        from app import llm
        model = Mock()
        model.n_ctx.return_value = 256
        model.tokenize.side_effect = [RuntimeError('tokenizer failed'), range(90), range(90)]
        with patch.object(llm, '_model', model), patch.object(llm, '_load_error', None):
            self.assertIsNone(llm.generate('问题', history=[]))
            with self.assertRaisesRegex(ValueError, '消息太长'):
                llm.generate('问题', history=[])
            model.create_chat_completion.assert_not_called()

    def test_invalid_speaker_features_do_not_register(self):
        from app import speaker
        audio = np.zeros(32000, dtype=np.float32)
        with patch.object(speaker, '_sessions', {}), patch.object(speaker, 'read_audio', return_value=audio), \
                patch.object(speaker, 'speech_audio', return_value=audio), patch.object(speaker, 'extractor') as extractor:
            session = speaker.create_session()['session']
            for output in ([[1., 1.]], [3e38, 3e38], [np.nan]):
                extractor.return_value.compute.return_value = output
                with self.subTest(output=output), self.assertRaises(ValueError):
                    speaker.enroll(session, '样本', b'pcm')
            self.assertEqual(speaker.profiles(session)['profiles'], [])
            extractor.return_value.compute.return_value = [1., 1.]
            profile = speaker.enroll(session, '样本', b'pcm')['profile']
            self.assertEqual(speaker.compare(session, profile['id'], b'pcm')['similarity'], 1.)

    def test_voice_recognizer_retries_when_model_is_on_another_drive(self):
        from app import voice_assistant as voice
        model = Path(os.environ['ZHIJUE_DATA_DIR'])
        for filename in ('model.int8.onnx', 'tokens.txt'):
            (model / filename).touch()
        runtime, recognizer = Mock(), Mock()
        factory = runtime.OfflineRecognizer.from_sense_voice
        factory.side_effect = [RuntimeError('temporary failure'), recognizer]
        recognizer.create_stream.return_value.result.text = '<|zh|>测试'
        pcm = np.full(8000, 1024, dtype='<i2').tobytes()
        voice.recognizer.cache_clear()
        self.addCleanup(voice.recognizer.cache_clear)
        with patch.object(voice, 'MODEL', model), patch.dict(sys.modules, sherpa_onnx=runtime), \
                patch.object(voice, 'has_speech', return_value=True), \
                patch.object(os.path, 'relpath', side_effect=ValueError('different drives')):
            with self.assertRaises(RuntimeError):
                voice.transcribe(pcm)
            self.assertEqual(voice.transcribe(pcm)['text'], '测试')
            self.assertIs(voice.recognizer(), recognizer)
        self.assertEqual(factory.call_count, 2)
        self.assertEqual(factory.call_args.kwargs['model'], str(model / 'model.int8.onnx'))

    def test_partial_semantic_batch_is_not_a_success(self):
        from app import semantic
        with patch.object(semantic, 'bge_inputs', return_value={'attention_mask': np.ones((2, 2))}), \
                patch.object(semantic, 'bge_session') as session:
            session.return_value.run.return_value = [np.ones((1, 2, 3))]
            with self.assertRaises(ValueError):
                semantic.compare(['一', '二'])

    def gallery_app(self):
        from app import image_search_api
        app = FastAPI()
        self.lock = asyncio.Lock()
        app.include_router(image_search_api.routes(self.lock))
        return app

    def test_gallery_transaction_index_and_search_can_retry(self):
        from app import image_search as search
        client = self.enterContext(TestClient(self.gallery_app(), raise_server_exceptions=False))
        base = '/api/image-search'
        with patch.object(sqlite3, 'connect', side_effect=sqlite3.OperationalError('private path')):
            response = client.get(base + '/sources')
            self.assertEqual(response.status_code, 503)
            self.assertNotIn('private path', response.text)
        source = client.post(base + '/galleries', data={'name': '测试'}).json()['id']
        upload = f"{base}/galleries/{source.split(':')[1]}/images"
        image = io.BytesIO()
        Image.new('RGB', (12, 10), 'blue').save(image, 'PNG')
        files = {'image': ('blue.png', image.getvalue(), 'image/png')}
        session = self.enterContext(patch.object(search, 'image_session')).return_value
        session.get_inputs.return_value = [Mock()]
        success = [np.ones((1, 384), np.float32)]
        session.run.side_effect = [RuntimeError('native error'), success, RuntimeError('native error'), success, success]
        response = client.post(upload, files=files)
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('native error', response.text)
        self.assertEqual(search.detail(source)['count'], 0)
        self.assertFalse(client.post(upload, files=files).json()['duplicate'])
        with search.database() as db:
            db.execute("UPDATE features SET vector=123")
        data = {'source': source}
        failed = client.post(base + '/index', data=data)
        self.assertIn('error', json.loads(failed.text.splitlines()[-1]))
        self.assertNotIn('native error', failed.text)
        self.assertEqual(search.detail(source)['indexed_count'], 0)
        retried = client.post(base + '/index', data=data)
        last = json.loads(retried.text.splitlines()[-1])
        self.assertTrue(last['complete'])
        result = client.post(base + '/search', files=files, data={**data, 'signature': last['signature']})
        self.assertEqual(result.json()['results'][0]['score'], 1.)

    def test_index_reserves_slot_before_headers_and_releases_on_cancel(self):
        app = self.gallery_app()
        path = '/api/image-search/index'
        data = {'source': 'gallery:000000000000'}

        async def race():
            headers = asyncio.Event()

            async def pause_first(scope, receive, send):
                async def send_paused(message):
                    if message['type'] == 'http.response.start' and not headers.is_set():
                        headers.set()
                        await asyncio.Event().wait()
                    await send(message)
                await app(scope, receive, send_paused)

            transport = httpx.ASGITransport(app=pause_first)
            async with httpx.AsyncClient(transport=transport, base_url='http://test') as client:
                first = asyncio.create_task(client.post(path, data=data))
                try:
                    await asyncio.wait_for(headers.wait(), 5)
                    second = await asyncio.wait_for(client.post(path, data=data), 5)
                finally:
                    first.cancel()
                    with self.assertRaises(asyncio.CancelledError):
                        await asyncio.wait_for(first, 5)
                self.assertEqual(second.status_code, 429)
                self.assertFalse(self.lock.locked())
                self.assertEqual((await client.post(path, data=data)).status_code, 200)

        asyncio.run(race())
