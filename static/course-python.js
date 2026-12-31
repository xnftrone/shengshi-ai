'use strict';
(() => {
  class CoursePython {
    constructor(onEvent,options={}){this.onEvent=onEvent;this.packages=options.packages||[];this.worker=null;this.pending=null;this.serial=0;this.ready=false;this.timer=null;}
    stop(message='执行已停止，Python变量已清空。请从头运行。'){
      this.worker?.terminate();this.worker=null;this.ready=false;clearTimeout(this.timer);
      const pending=this.pending;this.pending=null;if(pending)pending.reject(Error(message));
      this.onEvent({type:'stopped',message});
    }
    async run(code){
      if(this.pending)throw Error('上一段代码还在运行，请等待或点击停止。');
      if(!this.worker){
        const worker=new Worker('/static/course-python-worker.js?v=1.86.43');
        this.worker=worker;
        worker.onmessage=e=>this.receive(e.data);
        worker.onerror=()=>{
          if(this.worker===worker)this.stop('Python环境未能启动，请重试；如果仍失败，请检查网站运行资源是否完整。');
        };
      }
      const id=++this.serial;
      return new Promise((resolve,reject)=>{
        this.pending={id,resolve,reject};
        this.timer=setTimeout(()=>this.stop('加载或运行超时，环境已停止。请重试并从头运行。'),this.ready?30000:180000);
        this.worker.postMessage({type:'run',id,code,packages:this.packages});
      });
    }
    receive(event){
      if(!this.pending||event.id!==this.pending.id)return;
      if(event.type==='ready'){this.ready=true;clearTimeout(this.timer);this.timer=setTimeout(()=>this.stop('代码运行超过30秒，已停止并清空变量。请检查循环后从头运行。'),30000);}
      this.onEvent(event);
      if(event.type==='complete'||event.type==='error'){
        clearTimeout(this.timer);const pending=this.pending;this.pending=null;
        // An incomplete runtime cannot be reused. Normal Python exceptions,
        // in contrast, should leave the student's earlier variables intact.
        if(event.type==='error'&&!this.ready){this.worker.terminate();this.worker=null;}
        event.type==='error'?pending.reject(Error(event.message)):pending.resolve();
      }
    }
  }
  window.CoursePython=CoursePython;
})();
