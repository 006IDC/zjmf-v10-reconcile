const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),path=require('path');
const dir=path.resolve(process.argv[2]||__dirname+'/../public/plugins/addon/six_reconcile','template/admin/js/');
const config={rows:[],time:'2026-12-27 18:00:00',start:'2026-12-25',end:'2026-12-26',currency:'CNY'};
let vue,chosen=[],mode='first';
const Axios={get:async(endpoint,{params})=>{
  assert.equal(endpoint,'/six_reconcile/report');chosen.push(params);
  if(mode==='first')throw {data:{status:400,msg:'超过 5000 条，请缩短日期范围，未输出部分结果'}};
  if([401,403,404].includes(mode))throw {data:{status:mode,msg:'权限不足'}};
  if(mode==='network')throw Error('Network Error');
  return {data:{status:200,data:config}};
}};
const win={SixReconcile:require(dir+'/compare.js')};
function Vue(opts){vue=Object.assign({},opts.data(),opts.methods);this.$mount=()=>{};}
vm.runInNewContext(fs.readFileSync(dir+'/report.js','utf8'),{Vue,Axios,comConfig:{},comPagination:{},document:{getElementById(){}},window:win});
win.onload();
(async()=>{
 await vue.load();assert.match(vue.error,/5000/);assert.equal(vue.ready,false);
 mode='good';vue.start=config.start;vue.end=config.end;
 await vue.load();assert.equal(chosen[1].start,config.start);assert.equal(chosen[1].end,config.end);
 assert.equal(vue.ready,true);assert.equal(vue.rows.length,0);
 for (mode of [401,403,404]) {await vue.load();assert.equal(vue.ready,false);assert.equal(vue.error,'权限不足'); }
 mode='network';await vue.load();assert.equal(vue.ready,false);assert.equal(vue.busy,false);
 mode='good';await vue.load();assert.equal(vue.ready,true);assert.equal(vue.error,'');
 console.log('PASS initial size limit recovery, range, denied, network error and retry');
})().catch(e=>{console.error(e);process.exitCode=1});
