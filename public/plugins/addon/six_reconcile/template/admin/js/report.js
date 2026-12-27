(function (win) {
  const previous=win.onload, engine=win.SixReconcile;
  const labels={WaitReview:'付款待审核',WaitUpload:'待上传凭证',ReviewFail:'付款审核未通过',Paid:'已付款',Unpaid:'未付款',Refunded:'已退款',Cancelled:'已取消',PartiallyRefunded:'部分退款',
    completed:'采购完成',processing:'采购处理中',failed:'采购失败',pending:'采购待确认',missing:'无采购记录',
    Wait:'排队中',Exec:'执行中',Finish:'完成',Failed:'失败',Expired:'过期',Active:'已开通',Suspended:'已暂停',
    Deleted:'已删除',Pending:'开通中',renew:'续费',create:'新购',host:'新购',upgrade:'升降级',change_package:'变更配置',change_product:'变更商品'};
  const label=k=>labels[k]||k||'—';
  function download(name,text) {
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
    link.download=name+'.csv';document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  }
  win.onload=function () {
    new Vue({
      components:{comConfig,comPagination},
      data() {
        return {report:{rows:[]},rows:[],bills:null,onlyImported:true,start:'',end:'',busy:false,ready:false,error:'',detail:null,guide:false,
          query:'',level:'all',supplier:'',page:1,limit:10,
          levels:[{id:'all',title:'全部'},{id:'issue',title:'有差异'},{id:'review',title:'待核实'},{id:'ok',title:'已核对'}],
          columns:[['order','订单 / 实例',126],['vendor','供应商 / 上游单号',182],['status','收款 / 采购',138],
            ['cost','净成本 / 实扣',132],['gap','差额',90],['reason','核对结果',192],['action','操作',85]]
            .map(([colKey,title,width])=>({colKey,title,width}))};
      },
      computed:{
        changed(){return this.ready && (this.start!==this.report.start || this.end!==this.report.end);},
        suppliers() {
          const map=new Map();
          this.rows.forEach(r=>{if(r.sid && !map.has(r.sid))map.set(r.sid,{id:r.sid,label:(r.supplier||'供应商')+' #'+r.sid});});
          return Array.from(map.values());
        },
        scoped() {
          const q=this.query.trim().toLowerCase();
          return this.rows.filter(r=>(!this.supplier || r.sid===this.supplier) &&
            (!q || [r.oid,r.hid,r.rid,r.remote,r.invoice,r.supplier,r.b&&r.b.oid,r.b&&r.b.hid,r.b&&r.b.remote,r.b&&r.b.invoice,r.b&&r.b.rid,r.b&&r.b.status,r.sid,...r.reasons].join(' ').toLowerCase().includes(q)));
        },
        counts(){const c={all:this.scoped.length,issue:0,review:0,ok:0};this.scoped.forEach(r=>c[r.level]++);return c;},
        filtered(){return this.scoped.filter(r=>this.level==='all'||r.level===this.level);},
        visible(){return this.filtered.slice((this.page-1)*this.limit,this.page*this.limit);},
        empty(){return this.rows.length?'没有符合筛选条件的记录':'本期未发现关联上游的订单或账单';},
        fields(){
          const r=this.detail,b=r.b||{};
          return [['本地订单 / 实例',[r.oid||'—',r.hid||'—'].join(' / ')],['创建日 / 操作',(r.created||'—')+' / '+label(r.op)],
            ['供应商',(r.supplier||'')+' #'+r.sid],['上游订单 / 账单',(r.remote||'—')+' / '+(r.invoice||'—')],
            ['上游实例',r.rid],['本地收款 / 实例',label(r.payment)+' / '+label(r.host_status)],['采购 / 续费任务',label(r.state)+' / '+label(r.task)],
            ['整单金额 / 已退',(r.order_total||'—')+' / '+(r.refunded||'—')+' '+this.report.currency],
            ['分摊收入 / 原成本',(r.sale||'—')+' / '+(r.original||'—')+' '+this.report.currency],
            ['参考净成本',r.expected],
            ['账单中本地单 / 实例',(b.oid||'—')+' / '+(b.hid||'—')],['账单中上游单 / 账单',(b.remote||'—')+' / '+(b.invoice||'—')],
            ['账单状态 / 实扣',b.status && b.status+' / '+b.actual+' '+b.currency],['实扣减净成本',r.diff],
            ['本地 / 上游到期日',(r.due||'—')+' / '+(b.until||'—')]];
        },
        suggestion(){
          const r=this.detail;
          if(r.level==='ok' && r.payment==='Refunded')return '双方全额退款，净额为零。原采购成本只作追溯。';
          if(r.level==='ok')return '本次匹配字段一致。日期按当前实例记录核对，不能证明历史开通时间。';
          if(r.reasons.includes('同一实例多笔采购'))return '按原采购单号逐笔核实各笔扣款与重试记录，确认是否重复采购。请勿把整单金额重复计入。';
          if(r.purchase && r.reasons.includes('实例映射待核'))return '此处显示原采购供应商。请用原采购单号核对历史流水和实例变更记录，不要按当前商品供应商补单。';
          if(r.reasons.includes('该供应商尚未导入'))return '本批没有该供应商的流水。确认各家账单齐全后，可取消仅核对已导入供应商，检查整期漏单。';
          if(r.reasons.some(v=>v.includes('退')) || r.payment==='Refunded')return '先看订单退款记录，再核对该实例的上游退款流水。整单已退金额不能重复分配给每台实例。';
          if(r.reasons.includes('本地先到期'))return '上游当前到期日更晚。先查实例映射和本地同步记录，避免重复续费。';
          if(r.reasons.includes('上游先到期'))return '核实上游是否覆盖客户所购周期，再核查续费任务和扣款流水。';
          if(r.reasons.includes('金额差异'))return '上游净实扣比参考净成本'+(Number(r.diff)>0?'多 ':'少 ')+r.diff.replace('-','')+' '+this.report.currency+'。请核对上游优惠、调价和退款流水，勿直接补扣。';
          if(r.reasons.includes('缺采购记录') || r.reasons.includes('续费任务失败'))return '先查该实例的开通或续费任务，再用上游单号查扣款流水。确认未扣款前请勿补单。';
          if(!r.oid || r.reasons.includes('重复或一对多'))return '检查账期、供应商和单号，合并同笔扣款及退款后再导入。';
          return '先按实例核实供应商流水、订单和履约状态。缺记录或任务失败不能单独证明未扣款。';
        }
      },
      methods:{
        label,
        theme(r){return {issue:'danger',review:'warning',ok:'success'}[r.level];},
        select(level){this.level=level;this.page=1;},
        paginate(p){this.page=p.pageSize===this.limit?p.current:1;this.limit=p.pageSize;},
        apply(bills){
          this.rows=engine.compare(this.report.rows,bills,this.report.currency,this.onlyImported);
          this.bills=bills;this.supplier='';this.query='';this.select('all');this.detail=null;this.error='';
        },
        async load(){
          if(this.busy)return;
          this.busy=true;this.error='';this.ready=false;this.detail=null;
          try {
            const params=(this.report.time || this.start || this.end)?{start:this.start,end:this.end}:{};
            const {data}=await Axios.get('/six_reconcile/report',{params});
            if(Number(data.status)!==200)throw {data};
            const d=data.data,keep=this.report.start===d.start && this.report.end===d.end;
            this.start=d.start;this.end=d.end;this.report=d;this.apply(keep?this.bills:null);this.ready=true;
          } catch(e){
            const err=e && (e.data || (e.response && e.response.data));
            this.error=(err && err.msg) || '查询失败，请检查连接后重试';
            if(err && [401,403,404].includes(Number(err.status))) {
              this.report={rows:[]};this.rows=[];this.bills=null;
            }
          }
          finally{this.busy=false;}
        },
        scope(){
          this.rows=engine.compare(this.report.rows,this.bills,this.report.currency,this.onlyImported);
          this.page=1;this.detail=null;
        },
        reset(){this.apply(null);},
        async upload(e){
          const file=e.target.files[0];e.target.value='';if(!file||this.busy||this.changed)return;
          this.busy=true;
          try{
            if(file.size>2097152)throw Error('请使用不超过 2 MB 的 CSV');
            const bills=engine.parse(await file.text());
            this.onlyImported=true;
            this.apply(bills);
          }catch(err){this.error=(this.bills?'未导入，保留原账单。':'未导入。')+err.message;}
          finally{this.busy=false;}
        },
        sample(){download('上游账单模板-'+this.report.start,engine.template(this.report.rows));},
        exportRows(){
          const rows=this.filtered.map(r=>[r.created,r.oid,r.hid,r.sid,r.supplier,r.remote,r.invoice,r.rid,label(r.payment),label(r.state),label(r.task),
            r.order_total,r.refunded,r.sale,this.report.currency,r.original,r.expected,(r.b||{}).actual,(r.b||{}).currency,(r.b||{}).status,r.diff,r.due,(r.b||{}).until,
            (r.b||{}).oid,(r.b||{}).hid,(r.b||{}).remote,(r.b||{}).invoice,(r.b||{}).rid,({issue:'有差异',review:'待核实',ok:'已核对'})[r.level],r.reasons.join(' / ')||'已核对']);
          download('上下游对账-'+this.report.start+'至'+this.report.end,engine.csv([['创建日','本地单号','实例','供应商ID','供应商','上游单号','账单号','上游实例','收款','采购','续费任务','整单金额（不可重复汇总）','整单已退（不可重复汇总）','分摊收入','本币','原采购成本','参考净成本','净实扣','实扣币种','账单状态','差额','本地到期','上游到期','导入本地单号','导入实例','导入上游单号','导入账单号','导入上游实例','分类','结果'],...rows]));
        }
      },
      mounted(){this.load();}
    }).$mount(document.getElementById('content'));
    if(typeof previous==='function')previous();
  };
})(window);
