/* CSV 数据只读展示；时间计算统一使用北京时间。 */
(function (root) {
  'use strict';
  // 默认展示的申请年份；本地更新脚本也使用此值。
  var DEFAULT_YEAR = '2027';
  var PAGE_SIZE = 10;
  var DAY = 86400000;
  function beijingDay(now) { return new Date(now + 8 * 3600000).toISOString().slice(0, 10); }
  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    var time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }
  function instant(value) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?\+08:00$/.test(value || '') || !validDate(value.slice(0, 10))) return NaN;
    return Date.parse(value);
  }
  function cutoff(record) {
    if (record.precision === 'exact') return instant(record.deadline);
    // 仅有日期时，按当日结束计算；原始精度仍为 date，不改写维护表。
    if (record.precision === 'date' && validDate(record.deadline)) return Date.parse(record.deadline + 'T00:00:00+08:00') + DAY;
    return NaN;
  }
  // 仅精确到日期的记录在次日零点到期，但仍应显示在通知所写的当天。
  function deadlineDay(record) {
    return Number.isFinite(cutoff(record)) ? record.deadline.slice(0,10) : '';
  }
  function shiftMonth(month,offset) {
    var first=new Date(month+'-01T00:00:00Z');
    first.setUTCMonth(first.getUTCMonth()+offset);
    return first.toISOString().slice(0,7);
  }
  function calendarDays(month) {
    var first=new Date(month+'-01T00:00:00Z');
    var monday=first.getTime() - ((first.getUTCDay()+6)%7)*DAY;
    // 从月初所在周的周一排到月末所在周的周日，仅补齐首尾两周。
    var nextMonth=Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,1);
    var weeks=Math.ceil((nextMonth-monday)/(7*DAY));
    return Array.from({length:weeks*7},function(_,i){return new Date(monday+i*DAY).toISOString().slice(0,10);});
  }
  function preferredMonth(months,current) {
    var sorted=months.slice().sort();
    return sorted.find(function(month){return month>=current;}) || sorted[sorted.length-1] || current;
  }
  // 按实际截止时刻分组。只有同一时刻的条目放不下时才抽取，不改变全天明细顺序。
  function calendarPreview(entries,random) {
    random=random || Math.random;
    var groups=new Map(),preview=[];
    entries.forEach(function(item){
      var end=cutoff(item.record);
      if(!Number.isFinite(end))return;
      if(!groups.has(end))groups.set(end,[]);
      groups.get(end).push(item);
    });
    var times=Array.from(groups.keys()).sort(function(a,b){return a-b;});
    for(var i=0;i<times.length && preview.length<2;i++){
      var group=groups.get(times[i]);
      if(group.length<=2-preview.length){
        preview=preview.concat(group);
      }else{
        while(preview.length<2){
          var index=Math.floor(random()*group.length);
          preview.push(group.splice(index,1)[0]);
        }
      }
    }
    return preview;
  }
  function state(record, now) {
    now = now === undefined ? Date.now() : now;
    function result(kind, label, tone, hint) { return { kind:kind, label:label, expired:kind==='closed', tone:tone||'', hint:hint||'' }; }
    var end = cutoff(record);
    // 状态只由截止时间决定；旧状态、链接核验与开放时间不覆盖此规则。
    if (Number.isFinite(end) && now >= end) return result('closed', '已截止', 'closed');
    if (!Number.isFinite(end)) return result('open', '报名中');
    // “报名中”是按截止日期计算的清单状态，实际开放情况以原通知为准。
    if (end - now <= 3 * DAY) return result('open', '报名中', 'urgent', '3 天内截止');
    if (end - now <= 7 * DAY) return result('open', '报名中', 'week', '7 天内截止');
    return result('open', '报名中');
  }
  // 依次显示 7 天内截止、时间待定、更晚截止、已截止，组内按时间正序。
  function sortGroup(end, now) {
    if(!Number.isFinite(end)) return 1;
    if(end<=now) return 3;
    return end-now<=7*DAY ? 0 : 2;
  }
  function compare(a, b, now) {
    now = now === undefined ? Date.now() : now;
    var da=cutoff(a), db=cutoff(b);
    var groupDiff=sortGroup(da,now)-sortGroup(db,now);
    if(groupDiff || !Number.isFinite(da)) return groupDiff;
    return da-db;
  }
  function listPage(entries, requestedPage) {
    var count=Math.ceil(entries.length/PAGE_SIZE);
    var number=Math.max(1,Math.min(requestedPage,count));
    var start=(number-1)*PAGE_SIZE;
    return {number:number,count:count,start:start,items:entries.slice(start,start+PAGE_SIZE)};
  }
  function pageShortcuts(count,current) {
    if(count<=8)return Array.from({length:count},function(_,i){return i+1;});
    // 保留前两页和末页，中间从当前页起连续显示四页，靠近末页时向前补齐。
    var start=Math.max(3,Math.min(current || 1,count-4));
    var end=start+3,numbers=[1,2];
    // 只差一页时直接显示该页码。
    if(start>3)numbers.push(start===4 ? 3 : '…');
    for(var n=start;n<=end;n++)numbers.push(n);
    if(end<count-1)numbers.push(end===count-2 ? count-1 : '…');
    numbers.push(count);
    return numbers;
  }
  function matches(record, filters, now) {
    if(filters.year !== 'all' && record.year !== filters.year) return false;
    now = now === undefined ? Date.now() : now;
    var value=state(record,now), remaining=cutoff(record)-now;
    if(filters.status==='open' && value.expired) return false;
    if(filters.status==='closed' && !value.expired) return false;
    if(filters.status==='within3' || filters.status==='within7') {
      var days=filters.status==='within3' ? 3 : 7;
      if(value.expired || !Number.isFinite(remaining) || remaining<=0 || remaining>days*DAY) return false;
    }
    var search=(record.search || '').toLocaleLowerCase().replace(/\s+/g,'');
    var query=(filters.query || '').toLocaleLowerCase().replace(/\s+/g,'');
    return search.indexOf(query)>=0;
  }
  function beijingClock(now) { return new Date(now + 8 * 3600000).toISOString().slice(0,19).replace('T',' '); }
  function countdown(record, now) {
    if(state(record,now).expired) return '';
    var end=cutoff(record);
    if(!Number.isFinite(end)) return '';
    var seconds=Math.max(0,Math.ceil((end-now)/1000));
    var days=Math.floor(seconds/86400), hours=Math.floor(seconds%86400/3600), minutes=Math.floor(seconds%3600/60);
    var text='';
    if(days>0) text+=days+'天';
    if(days>0 || hours>0) text+=hours+'小时';
    if(days>0 || hours>0 || minutes>0) text+=minutes+'分';
    return '距截止 '+text+(seconds%60)+'秒';
  }
  function schoolKey(value) { return value.replace(/（/g,'(').replace(/）/g,')').replace(/\s/g,''); }
  var aliases={
    '哈尔滨工业大学(深圳)':'哈尔滨工业大学','哈尔滨工业大学(威海)':'哈尔滨工业大学',
    '电子科技大学(深圳)':'电子科技大学','清华大学(深圳)':'清华大学',
    '华北电力大学(保定)':'华北电力大学','北京理工大学(珠海校区)':'北京理工大学',
    '中国石油大学(北京)克拉玛依校区':'中国石油大学(北京)'
  };
  var api={defaultYear:DEFAULT_YEAR,state:state,compare:compare,matches:matches,cutoff:cutoff,beijingDay:beijingDay,schoolKey:schoolKey,schoolAliases:aliases,beijingClock:beijingClock,countdown:countdown,
    listPage:listPage,pageShortcuts:pageShortcuts,deadlineDay:deadlineDay,shiftMonth:shiftMonth,calendarDays:calendarDays,preferredMonth:preferredMonth,calendarPreview:calendarPreview};
  if(typeof module !== 'undefined' && module.exports) module.exports=api;
  if(!root.document) return;
  var document=root.document, list=document.getElementById('deadline-list'), form=document.getElementById('deadline-filters');
  if(!list || !form) return;
  var siteBase = new URL('../../', document.currentScript.src);
  var get=function(id){return document.getElementById(id);};
  var yearSel=get('ddl-year'),statusSel=get('ddl-status'),searchInput=get('ddl-search');
  var clockEl=get('ddl-current-time');
  var emptyEl=get('ddl-empty'),clearBtn=get('ddl-clear'),metaEl=get('ddl-meta-checked');
  var data=root.BOLU_DDL, records=data && Array.isArray(data.records) ? data.records : [];
  var logos=root.BOLU_SCHOOL_LOGOS || {};

  function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
  function link(text,href){var a=el('a',null,text);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;}
  // 起点按按钮宽高的百分比定位，位移用像素，避免小屏上的粒子飞到相邻条目。
  var goParticles=[
    [40,0,-3,-14],[92,6,12,-12],[100,55,15,2],[80,100,8,12],
    [51,100,1,15],[7,94,-12,11],[0,43,-15,-2],[16,0,-8,-11]
  ];
  function showGoParticles(event) {
    if(event.pointerType==='mouse' ? event.type!=='pointerover' : event.type!=='pointerdown')return;
    var button=event.target.closest('.deadline-go');
    if(!button || !button.animate || button.querySelector('.ddl-go-particle') ||
       root.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    goParticles.forEach(function(point,i){
      var dot=el('span','ddl-go-particle');
      dot.setAttribute('aria-hidden','true');
      dot.style.left=point[0]+'%';
      dot.style.top=point[1]+'%';
      button.appendChild(dot);
      var flight=dot.animate([
        {transform:'translate(0,0) scale(.65)',opacity:1},
        {transform:'translate('+point[2]*.7+'px,'+point[3]*.7+'px) scale(1)',opacity:1,offset:.45},
        {transform:'translate('+point[2]+'px,'+point[3]+'px) scale(.3)',opacity:0}
      ],{duration:400+i%3*40,easing:'ease-out'});
      flight.onfinish=flight.oncancel=function(){dot.remove();};
    });
  }
  list.addEventListener('pointerover',showGoParticles);
  list.addEventListener('pointerdown',showGoParticles);
  function projectName(r){return r.dept ? r.school+' - '+r.dept : r.school;}
  function deadlineTime(r) {
    var day=deadlineDay(r);
    if(!day)return el('span','deadline-unknown',r.dateText || '截止时间待确认');
    var time=el('time',null,day+' '+(r.precision==='date' ? '24:00' : r.deadline.slice(11,16)));
    time.dateTime=r.deadline;
    return time;
  }
  var items=records.map(function(record){return {record:record,day:deadlineDay(record)};});
  // 首次翻到所在页时再创建列表行，后续更新倒计时或返回该页时复用。
  function buildRow(item){
    var record=item.record;
    var article=el('article','deadline-record'); article.id=record.id;
    var summary=el('div','deadline-summary'), head=el('div','deadline-school');
    var badge=el('span','school-badge'); badge.setAttribute('aria-hidden','true');
    var fallback=el('span','school-monogram',record.school.slice(0,2)); badge.appendChild(fallback);
    var key=schoolKey(record.school), logo=logos[key] || logos[aliases[key]];
    if(logo){
      var img=el('img'); img.src=new URL(logo,siteBase).href;img.alt='';img.width=42;img.height=42;img.loading='lazy';img.decoding='async';
      img.addEventListener('load',function(){fallback.hidden=true;});
      img.addEventListener('error',function(){img.hidden=true;fallback.hidden=false;});
      badge.appendChild(img);
    }
    head.appendChild(badge);
    var schoolCopy=el('div','deadline-school-copy');
    schoolCopy.appendChild(el('h3',null,projectName(record)));
    head.appendChild(schoolCopy);
    summary.appendChild(head);
    var dateCell=el('div','deadline-date');
    dateCell.appendChild(deadlineTime(record));
    var countdownEl=el('span','deadline-countdown');dateCell.appendChild(countdownEl);
    summary.appendChild(dateCell);
    var statusCell=el('div'),label=el('span','deadline-status');
    statusCell.appendChild(label);summary.appendChild(statusCell);
    var srcCell=el('div');
    if(record.url){
      var sourceLink=link('Go',record.url);
      sourceLink.className='deadline-go';
      sourceLink.title='查看通知原文';
      sourceLink.setAttribute('aria-label','Go，查看'+projectName(record)+'的通知原文');
      srcCell.appendChild(sourceLink);
    }else srcCell.appendChild(el('span','muted','暂无来源'));
    summary.appendChild(srcCell);article.appendChild(summary);
    if(record.note || record.applyUrl || record.checked || record.validity==='review'){
      var box=el('div','deadline-notes');
      if(record.note)box.appendChild(el('p',null,'备注：'+record.note));
      if(record.checked)box.appendChild(el('p',null,'此条核验日期：'+record.checked));
      if(record.applyUrl){var p=el('p');p.appendChild(link('前往报名系统 ↗',record.applyUrl));box.appendChild(p);}
      schoolCopy.appendChild(box);
    }
    item.el=article;
    item.label=label;
    item.countdownEl=countdownEl;
  }
  var recordYears=Array.from(new Set(records.map(function(r){return r.year;}))).sort().reverse();
  var years=Array.from(new Set(recordYears.concat(data && Array.isArray(data.years) ? data.years : [], [DEFAULT_YEAR]))).sort().reverse();
  years.forEach(function(y){var o=el('option',null,y+'('+ (Number(y) + 1) +'年硕士入学)');o.value=y;o.defaultSelected=y===DEFAULT_YEAR;yearSel.appendChild(o);});
  yearSel.value=DEFAULT_YEAR;
  if(metaEl)metaEl.textContent=data && data.checked ? '最近单条核验：'+data.checked : '来源：历史清单整理，核验日期未记录';
  var visibleItems=[], nextBoundary=Infinity;
  var table=get('ddl-table'),pager=get('ddl-pagination'),currentPage=1,pageCount=0;
  var pageInput=get('ddl-page'),pageNumbers=get('ddl-page-numbers');
  var prevPage=get('ddl-page-prev'),nextPage=get('ddl-page-next');
  var listBtn=get('ddl-view-list'),calendarBtn=get('ddl-view-calendar'),calendar=get('ddl-calendar');
  var grid=get('ddl-days');
  var calendarView=new URL(root.location.href).searchParams.get('view')==='calendar';
  var month='',lastFilters='',byDay=new Map(),previews=new Map();
  var dialog=get('ddl-details'),details=get('ddl-details-list'),selection=null,detailRows=[];
  var tones=['urgent','week','','closed'];

  function renderPagination(page,total,automatic) {
    pager.hidden=page.count<=1;
    if(pager.hidden)return;
    if(!automatic || pageCount!==page.count){
      pageCount=page.count;
      get('ddl-page-count').textContent=pageCount;
      pageNumbers.replaceChildren();
      pageShortcuts(pageCount,page.number).forEach(function(number){
        if(number==='…'){
          var gap=el('span','ddl-page-gap',number);
          gap.setAttribute('aria-hidden','true');
          pageNumbers.appendChild(gap);
          return;
        }
        var button=el('button',null,number);
        button.type='button';
        if(number===page.number)button.setAttribute('aria-current','page');
        button.setAttribute('aria-label','第 '+number+' 页');
        button.setAttribute('aria-controls','deadline-list');
        button.addEventListener('click',function(){goToPage(number);});
        pageNumbers.appendChild(button);
      });
    }
    // 倒计时跨过状态边界时，保留用户尚未提交的页码。
    if(!automatic || document.activeElement!==pageInput){
      pageInput.value=String(page.number);
      pageInput.setCustomValidity('');
    }
    prevPage.disabled=page.number===1;
    nextPage.disabled=page.number===page.count;
    get('ddl-page-summary').textContent='第 '+(page.start+1)+'–'+(page.start+page.items.length)+' 条，共 '+total+' 条';
  }
  function goToPage(number) {
    currentPage=number;
    refresh();
    table.focus({preventScroll:true});
    table.scrollIntoView({block:'start'});
  }
  prevPage.addEventListener('click',function(){goToPage(currentPage-1);});
  nextPage.addEventListener('click',function(){goToPage(currentPage+1);});
  pageInput.addEventListener('input',function(){pageInput.setCustomValidity('');});
  get('ddl-page-jump').addEventListener('submit',function(event){
    event.preventDefault();
    var value=pageInput.value.trim(),number=Number(value);
    if(!/^\d+$/.test(value) || number<1 || number>pageCount){
      pageInput.setCustomValidity('请输入 1 到 '+pageCount+' 之间的整数页码');
      pageInput.reportValidity();
      pageInput.select();
      return;
    }
    goToPage(number);
  });

  function monthName(key){return key.slice(0,4)+'年'+key.slice(5,7)+'月';}
  function dayName(day){return monthName(day)+day.slice(8)+'日';}
  function dialogButton(cls,text,label,day,item){
    var button=el('button',cls,text);
    button.type='button';
    button.setAttribute('aria-label',label);
    button.setAttribute('aria-haspopup','dialog');
    button.addEventListener('click',function(){openDetails(day,item);});
    return button;
  }
  function renderDay(day,today) {
    var cell=el('div','ddl-day'),entries=byDay.get(day) || [],date=dayName(day);
    cell.dataset.day=day;
    if(day.slice(0,7)!==month)cell.classList.add('is-outside');
    if(day===today)cell.setAttribute('aria-current','date');
    var number=el('time','ddl-day-number',Number(day.slice(8)));
    number.dateTime=day;
    if(!entries.length){cell.appendChild(number);return cell;}

    var label=date+'，查看全部 '+entries.length+' 条截止信息';
    var all=dialogButton('ddl-day-open',null,label,day);
    var count=el('span','ddl-day-count',entries.length+' 条');
    // 移动端一格只显示一个数量标记，同日多项按最紧急的状态着色。
    count.dataset.tone=tones.find(function(tone){return entries.some(function(it){return it.tone===tone;});});
    if(!previews.has(day))previews.set(day,calendarPreview(entries));
    var preview=previews.get(day),remaining=entries.length-preview.length;
    all.appendChild(number);
    if(remaining>0)all.appendChild(el('sub','ddl-more','+'+remaining));
    all.appendChild(count);
    cell.appendChild(all);
    preview.forEach(function(item){
      var record=item.record,name=projectName(record);
      var chip=dialogButton('ddl-event',record.school,name+'，'+date+'截止，'+item.status,day,item);
      if(record.dept)chip.appendChild(el('span','ddl-event-dept',record.dept));
      chip.title=name;
      chip.dataset.tone=item.tone;
      cell.appendChild(chip);
    });
    return cell;
  }
  function renderMonth(key,keepPreviews) {
    if(!keepPreviews)previews.clear();
    month=key;
    var today=beijingDay(Date.now());
    get('ddl-month-title').textContent=monthName(month);
    var frag=document.createDocumentFragment();
    calendarDays(month).forEach(function(day){frag.appendChild(renderDay(day,today));});
    grid.replaceChildren(frag);
  }
  function refreshCalendar(filters,now,keepPreviews) {
    byDay.clear();
    var months=new Set();
    visibleItems.forEach(function(item){
      if(!byDay.has(item.day))byDay.set(item.day,[]);
      byDay.get(item.day).push(item);
      months.add(item.day.slice(0,7));
    });
    // 筛选后尽量留在原月。主动翻到的空月在切换标签页或更新倒计时时也应保留。
    var signature=JSON.stringify(filters);
    if(!month || (lastFilters!==signature && !months.has(month))){
      month=preferredMonth(Array.from(months),beijingDay(now).slice(0,7));
    }
    lastFilters=signature;
    renderMonth(month,keepPreviews);
    if(dialog.open)syncDetails();
  }

  function syncDetails() {
    var entries=byDay.get(selection.day) || [];
    if(selection.item)entries=entries.filter(function(it){return it===selection.item;});
    if(!entries.length){dialog.close();return;}
    if(entries.length===detailRows.length && entries.every(function(it,i){return it===detailRows[i].item;}))return;
    var single=entries.length===1;
    get('ddl-details-title').textContent=single ? projectName(entries[0].record) : dayName(selection.day);
    get('ddl-details-count').textContent=single ? '' : '共 '+entries.length+' 条';
    var frag=document.createDocumentFragment();
    detailRows=entries.map(function(item){
      var r=item.record,article=el('article'),fields=el('dl'),remaining=el('dd','ddl-remaining');
      if(!single)article.appendChild(el('h3',null,projectName(r)));
      var time=el('dd'),url=el('dd');
      time.appendChild(deadlineTime(r));
      if(r.url)url.appendChild(link(r.url,r.url));
      else url.textContent='暂无官方通知网址';
      fields.append(el('dt',null,'截止时间'),time);
      fields.append(el('dt',null,'倒计时'),remaining);
      fields.append(el('dt',null,'官方通知'),url);
      article.appendChild(fields);
      frag.appendChild(article);
      return {item:item,remaining:remaining};
    });
    details.replaceChildren(frag);
  }
  function openDetails(day,item) {
    selection={day:day,item:item};
    syncDetails();
    updateClock(Date.now());
    dialog.showModal();
    details.scrollTop=0;
  }
  get('ddl-close').addEventListener('click',function(){dialog.close();});
  dialog.addEventListener('click',function(event){if(event.target===dialog)dialog.close();});
  dialog.addEventListener('close',function(){
    if(dialog.open)return;
    // 打开官方通知再返回时，页面可能已重绘，原先触发弹窗的按钮已被替换。
    if(document.activeElement===document.body && selection){
      var dayButton=grid.querySelector('[data-day="'+selection.day+'"] .ddl-day-open');
      (dayButton || calendarBtn).focus({preventScroll:true});
    }
    selection=null;
    detailRows=[];
    details.replaceChildren();
  });
  get('ddl-prev').addEventListener('click',function(){renderMonth(shiftMonth(month,-1));});
  get('ddl-next').addEventListener('click',function(){renderMonth(shiftMonth(month,1));});
  get('ddl-today').addEventListener('click',function(){renderMonth(beijingDay(Date.now()).slice(0,7));});

  function switchView(useCalendar) {
    if(calendarView===useCalendar)return;
    calendarView=useCalendar;
    refresh();
    if(root.location.protocol==='file:')return;
    var url=new URL(root.location.href);
    if(calendarView)url.searchParams.set('view','calendar');
    else url.searchParams.delete('view');
    root.history.replaceState(root.history.state,'',url);
  }
  listBtn.addEventListener('click',function(){switchView(false);});
  calendarBtn.addEventListener('click',function(){switchView(true);});
  listBtn.parentElement.hidden=false;

  function updateClock(now) {
    if(clockEl){clockEl.textContent=beijingClock(now);clockEl.dateTime=new Date(now).toISOString();}
    if(calendarView){
      detailRows.forEach(function(row){
        row.remaining.textContent=countdown(row.item.record,now) || '已截止';
        row.remaining.dataset.tone=row.item.tone;
      });
      return;
    }
    visibleItems.forEach(function(it){var text=countdown(it.record,now);it.countdownEl.textContent=text;it.countdownEl.hidden=!text;});
  }
  function refresh(automatic){
    var now=Date.now(),filters={year:yearSel.value,status:statusSel.value,query:searchInput.value},frag=document.createDocumentFragment();
    var previous=visibleItems;
    nextBoundary=Infinity;
    items.forEach(function(it){
      var end=cutoff(it.record),start=instant(it.record.start);
      [end,end-3*DAY,end-7*DAY,start].forEach(function(boundary){if(Number.isFinite(boundary)&&boundary>now)nextBoundary=Math.min(nextBoundary,boundary);});
    });
    var results=items.filter(function(it){
      return (!calendarView || it.day) && matches(it.record,filters,now);
    });
    results.sort(function(a,b){return compare(a.record,b.record,now);});
    // 先对全部结果排序，再对列表分页。日历始终使用所有符合条件的日期。
    if(calendarView){
      pager.hidden=true;
      visibleItems=results;
    }else{
      var page=listPage(results,currentPage);
      currentPage=page.number;
      visibleItems=page.items;
      renderPagination(page,results.length,automatic);
    }
    visibleItems.forEach(function(it){
      var value=state(it.record,now);
      it.tone=value.tone;
      it.status=value.hint || value.label;
      if(calendarView)return;
      if(!it.el)buildRow(it);
      it.label.textContent=value.label;
      it.el.dataset.tone=value.tone;
      frag.appendChild(it.el);
    });
    var visible=visibleItems.length;
    list.replaceChildren(frag);
    listBtn.setAttribute('aria-pressed',String(!calendarView));
    calendarBtn.setAttribute('aria-pressed',String(calendarView));
    table.hidden=calendarView;
    calendar.hidden=!calendarView || !visible;
    if(calendarView){
      // 倒计时更新或从通知页返回时，筛选结果未变就保留正在阅读的两条。
      var keepPreviews=automatic===true && visible===previous.length && visibleItems.every(function(item,i){return item===previous[i];});
      refreshCalendar(filters,now,keepPreviews);
    }
    updateClock(now);
    var h2=emptyEl.querySelector('h2'),p=emptyEl.querySelector('p:not(.eyebrow)');
    if(!data || !Array.isArray(data.records)){h2.textContent='清单暂时未能加载。';p.textContent='请刷新页面后重试，或稍后再来查看。';}
    else if(!items.length){h2.textContent='暂未收录院校通知。';p.textContent='维护者录入后，将在这里显示。';}
    else if(!visible){h2.textContent='没有符合条件的信息。';p.textContent='试着修改关键词或报名状态，也可以重置筛选。';}
    emptyEl.hidden=visible>0;clearBtn.hidden=!items.length;
  }
  form.addEventListener('submit',function(event){event.preventDefault();});
  function applyFilters(){currentPage=1;refresh();}
  var timer=null;
  searchInput.addEventListener('input',function(){clearTimeout(timer);timer=setTimeout(applyFilters,120);});
  form.addEventListener('change',function(event){if(event.target!==searchInput)applyFilters();});
  form.addEventListener('reset',function(){setTimeout(function(){yearSel.value=DEFAULT_YEAR;month='';applyFilters();},0);});
  clearBtn.addEventListener('click',function(){form.reset();});
  document.addEventListener('visibilitychange',function(){if(!document.hidden)refresh(true);});
  var lastTick=Date.now();
  setInterval(function(){
    if(document.hidden)return;
    var now=Date.now();
    if(now>=nextBoundary || now<lastTick || now-lastTick>2000 || (calendarView && beijingDay(now)!==beijingDay(lastTick)))refresh(true);
    else updateClock(now);
    lastTick=now;
  },1000);
  refresh();
})(typeof window!=='undefined' ? window : globalThis);
