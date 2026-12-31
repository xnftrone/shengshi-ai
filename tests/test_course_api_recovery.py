"""Course API state transitions using temporary projects and synthetic images."""
import asyncio
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import patch

import numpy as np
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image


def picture(color):
    photo = io.BytesIO()
    Image.new('RGB', (12, 12), color).save(photo, 'PNG')
    return {'sample': ('photo.png', photo.getvalue(), 'image/png')}


class CourseRecoveryTest(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch('os.environ', dict(os.environ, ZHIJUE_DATA_DIR=temp)))
        self.enterContext(patch.object(sys, 'path', [str(Path(__file__).resolve().parents[1]), *sys.path]))
        from app import main, workshop
        self.work = workshop
        self.enterContext(patch.object(workshop, 'WORK_ROOT', Path(temp) / 'workshops'))
        workshop.WORK_ROOT.mkdir(exist_ok=True)
        self.enterContext(patch.object(workshop.learning, 'image_feature', return_value=np.array([1., 0.])))
        self.client = self.enterContext(TestClient(main.app))

    def post(self, url, status=200, **kwargs):
        response = self.client.post(url, **kwargs)
        self.assertEqual(response.status_code, status, response.text[:300])
        return response.json()

    def dataset(self):
        result = self.post('/api/courses/lesson-two/datasets', data={
            'name': '颜色', 'first': '红', 'second': '绿', 'task': '分色', 'rule': '看颜色'})
        self.source = result['dataset']['id']
        for label, color in [('红', 'red'), ('绿', 'green')]:
            self.post(f'/api/datasets/{self.source}/samples', data={'label': label}, files=picture(color))
        return result['course_notes']

    def project(self):
        self.dataset()
        self.project_id = self.post('/api/courses/lesson-three/projects', data={
            'source_dataset_id': self.source, 'name': '颜色实验'})['dataset']['id']
        self.base = f'/api/workshop/datasets/{self.project_id}'
        return self.train()

    def train(self):
        model = self.work.train_dataset(self.project_id, {'epochs': 1, 'validation_split': 0})
        return model['id']

    def test_notes_require_the_reviewed_revision(self):
        old = self.dataset()
        url = f'/api/datasets/{self.source}/lesson-two'
        current = self.client.get(url).json()['dataset']['revision']
        for revision in [{'revision': old['revision']}, {'revision': True}, {}]:
            response = self.client.put(url, json={'checks': ['labels'], **revision})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(self.client.get(url).json()['course_notes'], old)
        response = self.client.put(url, json={**old, 'revision': current, 'checks': ['labels']})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(url).json()['course_notes']['revision'], current)

    def test_changing_either_model_checks_its_labels_against_the_other(self):
        first = self.project()
        second = self.train()
        url = self.base + '/lesson-three'
        for slot, model in [('model_a', first), ('model_b', second)]:
            self.post(url + '/models', data={'slot': slot, 'model_id': model})
        self.post(f'/api/datasets/{self.source}/samples', data={'label': '蓝'}, files=picture('blue'))
        incompatible = self.train()
        for slot in ('model_b', 'model_a'):
            self.post(url + '/models', 400, data={'slot': slot, 'model_id': incompatible})
        state = self.client.get(url).json()['course']
        self.assertEqual((state['model_a'], state['model_b']), (first, second))

    def test_four_training_reserves_cpu_before_stream_and_survives_disconnect(self):
        from app import course_four_api
        release = Event()

        def train(*args):
            if not release.wait(5):
                raise AssertionError('training timed out')
            return {}

        async def run():
            lock = asyncio.Lock()
            router = course_four_api.routes(lock)
            submit = next(r.endpoint for r in router.routes if r.path.endswith('/train'))
            with patch.object(course_four_api.lesson, 'train', side_effect=train) as worker:
                try:
                    first = await submit('project', 'experiment', 'a', 1)
                    await first.body_iterator.aclose()
                    with self.assertRaises(HTTPException) as busy:
                        await submit('project', 'experiment', 'b', 1)
                    self.assertEqual(busy.exception.status_code, 429)
                finally:
                    release.set()
                    await asyncio.gather(*course_four_api.running)
                worker.assert_called_once()
                self.assertFalse(lock.locked())
                retry = await submit('project', 'experiment', 'b', 1)
                events = [json.loads(line) async for line in retry.body_iterator]
                self.assertEqual(events[-1]['type'], 'complete')
                self.assertFalse(lock.locked())

        asyncio.run(run())

    def experiment(self):
        model = self.project()
        path = self.base + '/lesson-four/experiments'
        result = self.post(path, data={'model_id': model, 'name': '拍摄'})
        endpoint = path + '/' + result['lesson_four']['experiments'][0]['id']
        for pool, colors in [('validation', ['maroon', 'coral', 'lime', 'olive']),
                             ('test', ['crimson', 'tomato', 'teal', 'forestgreen'])]:
            for label, color in zip(['红', '红', '绿', '绿'], colors):
                self.post(endpoint + '/photos', files=picture(color),
                          data={'pool': pool, 'truth': label, 'condition': '色块'})
        return endpoint

    def test_four_missing_photo_can_be_removed_before_sealing(self):
        from app import course_four
        endpoint = self.experiment()
        item = self.client.get(self.base + '/lesson-four').json()['lesson_four']['experiments'][0]
        photo = item['test'][0]
        course_four.image_path(self.project_id, item['id'], 'test', photo['id']).unlink()
        self.post(endpoint + '/seal', 400)
        self.assertEqual(self.client.get(photo['url']).status_code, 404)
        self.assertEqual(self.client.delete(photo['url']).status_code, 200)
        self.post(endpoint + '/photos', files=picture('pink'),
                  data={'pool': 'test', 'truth': '红', 'condition': '补拍'})
        self.post(endpoint + '/seal')

    def test_four_failed_training_save_rolls_back_model_and_allows_retry(self):
        from app import course_four
        endpoint = self.experiment()
        previous = self.post(endpoint + '/seal')
        for module, name in [(course_four, 'save'), (self.work, '_save_project')]:
            with self.subTest(save=name), patch.object(module, name, side_effect=OSError('disk full')), \
                    self.assertLogs(level='ERROR'):
                reply = self.client.post(endpoint + '/train', data={'slot': 'a', 'epochs': 1})
                self.assertEqual(json.loads(reply.text.splitlines()[-1])['type'], 'error')
                self.assertNotIn('disk full', reply.text)
            self.assertEqual(self.client.get(self.base + '/lesson-four').json(), previous)
        retry = self.client.post(endpoint + '/train', data={'slot': 'a', 'epochs': 1})
        event = json.loads(retry.text.splitlines()[-1])
        self.assertEqual(event['type'], 'complete')
        item = event['detail']['lesson_four']['experiments'][0]
        self.assertEqual(item['candidates']['a']['id'], event['detail']['latest_model']['id'])

    def test_ten_rejects_incomplete_revision_and_recovers_from_generation_error(self):
        url = '/api/courses/lesson-ten/generate'
        writing = {'mode': 'revise', 'brief': {'theme': '花', 'scene': '校园', 'audience': '同学', 'mood': '快乐'}}
        verse = '窗边花正开，风送一枝来。提笔描春色，同桌笑满腮。'
        with patch('app.course_ten.course_generate', side_effect=[RuntimeError('暂不可用'), {'raw': verse}]) as generate:
            self.post(url, 400, json=writing)
            generate.assert_not_called()
            writing.update(original='花开', instruction='加入同学')
            self.post(url, 503, json=writing)
            result = self.post(url, json=writing)
            self.assertTrue(result['format']['passed'])
            self.assertIn(writing['instruction'], result['prompt'])

    def test_twelve_seals_before_inference_then_retries_and_reuses_the_score(self):
        model = self.project()
        url = self.base + '/lesson-twelve'
        runs = url + '/runs'
        run = self.post(runs, data={'model_id': model, 'reason': '测试颜色'})['lesson_twelve']['runs'][0]
        endpoint = runs + '/' + run['id']
        self.post(endpoint + '/test', 400)
        for label, color in [('红', 'maroon'), ('红', 'coral'), ('绿', 'lime'), ('绿', 'olive')]:
            result = self.post(endpoint + '/photos', files=picture(color),
                               data={'pool': 'photos', 'truth': label, 'condition': '合成色块'})
        photo = result['lesson_twelve']['runs'][0]['photos'][0]
        from app import course_twelve
        course_twelve.photo_path(self.project_id, run['id'], photo['id']).unlink()
        self.post(endpoint + '/test', 400)
        self.assertEqual(self.client.delete(photo['url']).status_code, 200)
        self.post(endpoint + '/photos', files=picture('salmon'),
                  data={'pool': 'photos', 'truth': '红', 'condition': '补拍'})
        with patch.object(self.work, 'evaluate', side_effect=ValueError('暂不可用')):
            self.post(endpoint + '/test', 400)
        state = self.client.get(url).json()['lesson_twelve']['runs'][0]
        self.assertTrue(state['sealed'])
        self.assertIsNone(state['result'])
        self.assertEqual(self.client.delete(state['photos'][0]['url']).status_code, 400)
        with patch.object(self.work, 'evaluate', return_value={'label': '红'}) as evaluate:
            score = self.post(endpoint + '/test')['lesson_twelve']['runs'][0]['result']
            self.assertEqual((score['correct'], score['total']), (2, 4))
            self.assertEqual(self.post(endpoint + '/test')['lesson_twelve']['runs'][0]['result'], score)
            self.assertEqual(evaluate.call_count, 4)


if __name__ == '__main__':
    unittest.main(verbosity=2)
