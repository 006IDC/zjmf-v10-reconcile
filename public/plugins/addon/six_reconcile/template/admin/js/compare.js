(function (root) {
  'use strict';
  const headings = ['供应商ID','上游订单号','上游账单号','本地订单号','本地实例ID','上游实例ID','币种','实扣金额','账单状态','上游当前到期日'];
  const columns = ['sid','remote','invoice','oid','hid','rid','currency','actual','status','until'];
  const local = r => r.oid && r.hid ? [r.sid,'L',r.oid,r.hid].join('/') : '';
  const keys = r => [local(r), r.remote && r.sid+'/O/'+r.remote, r.invoice && r.sid+'/I/'+r.invoice].filter(Boolean);
  const cents = s => {
    const m = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(s));
    if (!m) throw Error('金额须为数字，最多两位小数');
    return (m[1] ? -1 : 1) * (Number(m[2])*100 + Number((m[3]||'').padEnd(2,'0')));
  };
  const money = n => (n/100).toFixed(2);
  function csv(rows) {
    return '\uFEFF'+rows.map(row => row.map(v => {
      let s = String(v == null ? '' : v).replace(/[\x00-\x1f]/g,' ');
      if (/^\s*[=+@-]/.test(s) && !/^-\d+(\.\d{1,2})?$/.test(s)) s = "'"+s;
      return '"'+s.replace(/"/g,'""')+'"';
    }).join(',')).join('\r\n');
  }
  function template(rows) {
    return csv([headings,...rows.map(r => columns.map((k,i)=>i<7?r[k]:''))]);
  }
  function parse(text) {
    const lines = text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    if (lines.length<2 || lines.length>10001) throw Error('账单须含 1 至 10000 行数据');
    const split = line => line.split(',').map(s=>s.trim().replace(/^"([^"]*)"$/,'$1').trim());
    if (split(lines.shift()).join(',')!==headings.join(',')) throw Error('表头不符，请使用下载的 UTF-8 模板');
    return lines.map((line,i)=>{
      const cells=split(line);
      function fail(msg) { throw Error('第 '+(i+2)+' 行，'+msg); }
      if (cells.length!==columns.length) fail('列数不符，请勿使用千位分隔符');
      const r={};
      columns.forEach((k,j)=>{r[k]=cells[j];});
      if (!r.sid || (!r.remote && !r.invoice && !local(r)) || (!!r.oid!==!!r.hid))
        fail('请填供应商 ID 和单号，本地订单与实例需成对填写');
      for (const v of cells.slice(0,6)) if (v && (!/^[1-9]\d{0,19}$/.test(v) ||
        (v.length===20 && v>'18446744073709551615'))) fail('编号须为正整数，长单号请按文本填写');
      if (!/^[A-Z]{3}$/.test(r.currency)) fail('请填写三位大写币种代码');
      if (!['已扣款','未扣款','已退款','部分退款'].includes(r.status)) fail('账单状态不符合模板');
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(r.actual)) fail('实扣须为非负数字，最多两位小数');
      if (['已退款','未扣款'].includes(r.status) && cents(r.actual)!==0) fail('已退款或未扣款的净实扣应为 0');
      if (r.status==='部分退款' && cents(r.actual)===0) fail('部分退款请填写剩余实扣，已全退请选已退款');
      if (r.until && (!/^20\d\d-\d\d-\d\d$/.test(r.until) || !Number.isFinite(Date.parse(r.until)) ||
          new Date(r.until).toISOString().slice(0,10)!==r.until)) fail('到期日请填 YYYY-MM-DD');
      return r;
    });
  }
  function index(rows) {
    const map = new Map();
    rows.forEach(r=>keys(r).forEach(k=>{
      if (!map.has(k)) map.set(k,[]);
      map.get(k).push(r);
    }));
    return map;
  }
  function compare(rows, bills, currency, onlyImported=false) {
    const vendors=onlyImported && bills ? new Set(bills.map(b=>b.sid)) : null;
    const sources=index(rows), statements=index(bills||[]), seen=new Set();
    const output=rows.map(r=>{
      const issues=[], notes=[];
      const warn = s=>issues.push(s);
      const possible=new Set();
      let ambiguous=false;
      for (const k of keys(r)) {
        const match=statements.get(k)||[];
        if (match.length===1) possible.add(match[0]);
        if (sources.get(k).length>1 || match.length>1) ambiguous=true;
      }
      let b=possible.size===1 ? Array.from(possible)[0] : null;
      if (b && keys(b).some(k=>{
        const owners=sources.get(k)||[];
        return owners.length>1 || (owners.length===1 && owners[0]!==r) || statements.get(k).length>1;
      })) ambiguous=true;
      if (ambiguous || possible.size>1) {warn('重复或一对多'); b=null;}
      if (b && ['remote','invoice','oid','hid','rid'].some(k=>r[k] && b[k] && r[k]!==b[k])) {
        warn('编号冲突'); b=null;
      }
      if (b) seen.add(b);
      // Pending payment is not evidence of a failed procurement.
      const beforePayment=['Unpaid','Cancelled','WaitReview','ReviewFail','WaitUpload'].includes(r.payment);
      if (beforePayment && !r.purchase && !r.task && !issues.length && (!b || b.status==='未扣款')) {
        return {...r,b,level:'review',reasons:[r.payment==='Cancelled'?'订单已取消，未见采购':'尚未收款，未见采购']};
      }
      if (!r.purchase) warn('缺采购记录');
      if (!r.items) warn('缺关联子项');
      if (r.items>1) warn('重复子项');
      if (r.multiple_purchases) warn('同一实例多笔采购');
      if (!r.rid || !r.supplier) notes.push('实例映射待核');
      if (r.removed || !r.host_status) warn('本地实例不存在');
      if (r.payment==='Paid' && ['Failed','Unpaid','Pending','Deleted'].includes(r.host_status)) warn('已付未正常开通');
      if (r.host_status && !['Active','Failed','Unpaid','Pending','Deleted'].includes(r.host_status)) notes.push('实例状态待核');
      if (r.task==='Wait' || r.task==='Exec') notes.push(r.task==='Wait'?'续费排队中':'续费执行中');
      else if (r.task && r.task!=='Finish') warn(({Failed:'续费任务失败',Expired:'续费任务过期'})[r.task] || '续费任务待查');
      if (r.kind==='renew' && !r.task) notes.push('续费任务待核');
      if (r.state==='failed') warn('采购失败');
      if (r.state==='processing') notes.push('采购处理中');
      if (!['completed','failed','processing','missing'].includes(r.state)) notes.push('采购未确认');
      if (!r.remote && !r.invoice) notes.push('缺上游单号');
      const kinds={host:['create'],renew:['renew'],upgrade:['change_package','change_product','upgrade']};
      const operation=(kinds[r.kind]||[]).includes(r.op);
      if (r.purchase && !operation) notes.push('采购操作待核');
      const weak=b && !(b.remote && b.remote===r.remote) && !(b.invoice && b.invoice===r.invoice);
      if (weak) notes.push('仅本地编号配对');
      // V10 sets Refunded even for a partial refund. These amounts belong to the whole order.
      const full=r.payment==='Refunded' && Number(r.refunding)===0 &&
        cents(r.order_total||'0')>0 && cents(r.refunded||'0')===cents(r.order_total);
      const settled=full && b && b.status==='已退款' && cents(b.actual)===0;
      const pending=Number(r.refunding)>0;
      const refund=pending || ['Refunded','PartiallyRefunded'].includes(r.payment) || cents(r.refunded||'0')!==0;
      if (refund && !settled) {
        if (pending) notes.push('本站退款处理中');
        else if (full && b && ['已扣款','部分退款'].includes(b.status)) warn('本站全退，上游仍有扣款');
        else if (full) notes.push('本站全退，核对上游退款');
        else {
          notes.push('核对整单退款及实例分摊');
          if (b && b.status==='已扣款') notes.push('上游仍扣款');
        }
      } else if (!refund && r.payment!=='Paid') {
        if ((b && ['已扣款','部分退款'].includes(b.status)) || (!b && r.state==='completed')) warn('收付状态不符');
        else notes.push('核对未付或取消');
      }
      let expected='', diff='';
      const same = /^[A-Z]{3}$/.test(currency) && currency===r.currency && (!b || b.currency===currency);
      if (!same) notes.push('币种不明或不一致');
      if (operation && r.purchase && !r.multiple_purchases && r.state==='completed' && (r.remote || r.invoice) && same && r.items===1) {
        const n=cents(r.sale)-cents(r.profit);
        if (n>=0) expected=money(n);
      }
      const original=expected;
      if (settled && original!=='') expected='0.00';
      // No per-host net cost can be inferred from an order-level partial refund.
      if (original==='') notes.push('采购成本待核');
      if (!settled && (refund || r.payment!=='Paid' || (b && ['已退款','部分退款'].includes(b.status)))) expected='';
      if (b) {
        if (!refund && r.payment==='Paid' && b.status!=='已扣款') warn('上游'+b.status);
        if (expected!=='' && !weak && !ambiguous && r.rid && r.supplier && !r.removed && r.host_status) {
          diff=money(cents(b.actual)-cents(expected));
          if (diff!=='0.00') warn('金额差异');
        }
        if (b.until && r.due && b.rid && r.rid) {
          if (b.until<r.due) warn('上游先到期');
          if (b.until>r.due) warn('本地先到期');
        } else if (r.kind==='renew' || b.until) notes.push('到期日待核');
      } else if (vendors && !vendors.has(r.sid)) notes.push('该供应商尚未导入');
      else if (bills && !ambiguous && !possible.size) warn('账单未匹配');
      else if (!bills && !issues.length && !notes.length) notes.push('待导入账单');
      const level=issues.length?'issue':notes.length?'review':'ok';
      return {...r, b, original, expected, diff, level, reasons:issues.concat(notes), };
    });
    (bills||[]).forEach(b=>{
      if (!seen.has(b)) {
        const reasons=['账单未配对'];
        if (keys(b).some(k=>statements.get(k).length>1)) reasons.push('重复账单');
        if (keys(b).some(k=>sources.has(k))) reasons.push('编号冲突或多条候选');
        output.push({sid:b.sid,remote:b.remote,invoice:b.invoice,rid:b.rid,b,level:'issue',reasons});
      }
    });
    const rank={issue:0,review:1,ok:2};
    return output.sort((a,b)=>rank[a.level]-rank[b.level] || Number(b.oid||0)-Number(a.oid||0))
      .map((r,i)=>({...r,key:String(i)}));
  }
  const api={parse,compare,template,csv};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else root.SixReconcile=api;
})(this);
