import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture, deferred, settle, nodes, text} from './helpers/leagueContextHarness.ts';
test('team history includes incoming trades and add/drop while excluding other members and filtering types', async () => {
 const h=fixture(), request=deferred();
 const Panel=h.load('src/components/League/TransactionHistory.tsx',{'../../api/transaction':{getTransactionHistory:()=>request.promise}}).default;
 const props={leagueId:10,memberId:11,history:true,isCurrent:()=>true,members:[],teamNameLookup:{}};
 h.render(Panel,props);request.resolve([
 {id:1,type:'TRADE',status:'COMPLETED',memberFromId:12,memberToId:11,fromTeams:[{id:1,displayName:'Alpha'}],createdAt:'2026-12-01'},
 {id:2,type:'FREE_AGENT',status:'COMPLETED',memberFromId:11,memberToId:11,toTeams:[{id:2,displayName:'Bravo'}],createdAt:'2026-12-02'},
 {id:3,type:'TRADE',status:'REJECTED',memberFromId:12,memberToId:13,fromTeams:[{id:3,displayName:'Hidden'}],createdAt:'2026-12-03'}]);
 await settle();h.render(Panel,props);assert.ok(text(h.tree).includes('Alpha'));assert.ok(text(h.tree).includes('Bravo'));assert.ok(!text(h.tree).includes('Hidden'));
 const trade=nodes(h.tree).find(n=>n.type==='button'&&text(n)==='Trades');assert.ok(trade);trade.props.onClick();h.render(Panel,props);assert.ok(text(h.tree).includes('Alpha'));assert.ok(!text(h.tree).includes('Bravo'));h.dispose();
});
test('league history shows unsuccessful trades and ignores obsolete refreshes', async () => {
 const h=fixture(), requests:any[]=[];let current=true;
 const Panel=h.load('src/components/League/TransactionHistory.tsx',{'../../api/transaction':{getTransactionHistory:(...args:any[])=>{const d=deferred();requests.push({...d,args});return d.promise;}}}).default;
 const props={leagueId:10,history:true,isCurrent:()=>current,members:[],teamNameLookup:{}};
 h.render(Panel,props);requests[0].resolve([{id:1,type:'TRADE',status:'REJECTED',memberFromId:12,memberToId:13,createdAt:'2026-12-03',fromTeams:[{id:3,displayName:'Charlie'}]}]);
 await settle();h.render(Panel,props);assert.ok(text(h.tree).includes('Charlie'));assert.ok(text(h.tree).includes('Rejected'));
 const refresh=nodes(h.tree).find(n=>n.type==='button'&&n.props['aria-label']==='Refresh transaction history');assert.ok(refresh);
 const pending=refresh.props.onClick();current=false;h.dispose();assert.equal(requests[1].args[1].aborted,true);requests[1].resolve([]);await pending;await refresh.props.onClick();assert.equal(requests.length,2);
});
test('dedicated history page selects team scope from the URL and clears content during context changes', () => {
 const h=fixture();let scope='team';let context:any={league:{leagueId:10,memberId:11,leagueName:'Test League'},isMember:true,isCurrent:()=>true,scopeKey:'1'};
 const calls:any[]=[];
 const Page=h.load('src/screens/League/LeagueTransactionHistoryPage.tsx',{
  'react-router-dom':{Link:'a',useParams:()=>({league_id:'10'}),useSearchParams:()=>[new URLSearchParams({scope})]},
  '../../hooks/useLeagueContext':{useLeagueContext:()=>context},
  '../../components/League/TransactionHistory':{default:(props:any)=>{calls.push(props);return 'History content';}},
 }).default;
 h.render(Page);assert.equal(calls.at(-1).memberId,11);
 scope='league';h.render(Page);assert.equal(calls.at(-1).memberId,undefined);
 context={...context,league:null,loading:true,scopeKey:'2'};h.render(Page);assert.ok(!text(h.tree).includes('History content'));assert.ok(text(h.tree).includes('Loading league'));
 context={...context,league:{leagueId:10,memberId:null},loading:false,isMember:false};scope='team';h.render(Page);assert.ok(!text(h.tree).includes('History content'));assert.ok(text(h.tree).includes('membership is required'));h.dispose();
});
test('week grouping always orders weeks descending, keeps moves newest first, and responds to filters', async () => {
 const h=fixture(), request=deferred();
 const Panel=h.load('src/components/League/TransactionHistory.tsx',{'../../api/transaction':{getTransactionHistory:()=>request.promise}}).default;
 const props={leagueId:10,isCurrent:()=>true};
 const tx=(id:number,weekNumber:number|null,createdAt:string,type='TRADE')=>({id,weekNumber,createdAt,type,status:'COMPLETED',memberFromId:11,memberToId:12,fromTeams:[{id,displayName:`Move ${id}`} ]});
 h.render(Panel,props);request.resolve([tx(1,2,'2026-12-09'),tx(2,3,'2026-12-01'),tx(3,3,'2026-12-02','FREE_AGENT'),tx(4,null,'2026-12-10')]);
 await settle();h.render(Panel,props);
 assert.ok(!nodes(h.tree).some(n=>n.type==='button'&&text(n)==='Group by week'));
 assert.deepEqual(nodes(h.tree).filter(n=>n.type==='h2').map(text),['Week 3','Week 2','Unassigned week']);
 let body=text(h.tree);assert.ok(body.indexOf('Move 3')<body.indexOf('Move 2'));assert.ok(body.indexOf('Move 2')<body.indexOf('Move 1'));assert.ok(body.indexOf('Move 1')<body.indexOf('Move 4'));
 nodes(h.tree).find(n=>n.type==='button'&&text(n)==='Add/Drop').props.onClick();h.render(Panel,props);
 assert.deepEqual(nodes(h.tree).filter(n=>n.type==='h2').map(text),['Week 3']);
 h.dispose();
});
test('history labels each school with its conference and handles missing conference names', async () => {
 const h=fixture(), request=deferred();
 const Panel=h.load('src/components/League/TransactionHistory.tsx',{'../../api/transaction':{getTransactionHistory:()=>request.promise}}).default;
 const props={leagueId:10,isCurrent:()=>true};
 h.render(Panel,props);request.resolve([{id:1,type:'TRADE',status:'COMPLETED',weekNumber:1,createdAt:'2026-12-01',memberFromId:11,memberToId:12,
 fromTeams:[{id:1,displayName:'Alpha',conferenceName:'SEC'},{id:2,displayName:'Bravo',conferenceName:'Big Ten'}],toTeams:[{id:3,displayName:'Charlie',conferenceName:null}]}]);
 await settle();h.render(Panel,props);
 assert.ok(text(h.tree).includes('Alpha (SEC)'));assert.ok(text(h.tree).includes('Bravo (Big Ten)'));assert.ok(text(h.tree).includes('Charlie'));assert.ok(!text(h.tree).includes('(null)'));h.dispose();
});
test('conference filter matches either side of a trade and combines with transaction type', async () => {
 const h=fixture(), request=deferred();
 const Panel=h.load('src/components/League/TransactionHistory.tsx',{'../../api/transaction':{getTransactionHistory:()=>request.promise}}).default;
 const props={leagueId:10,isCurrent:()=>true};
 const tx=(id:number,type:string,from:string,to:string)=>({id,type,status:'COMPLETED',weekNumber:id,createdAt:'2026-12-01',memberFromId:11,memberToId:12,fromTeams:[{id:1,displayName:`From ${id}`,conferenceName:from}],toTeams:[{id:2,displayName:`To ${id}`,conferenceName:to}]});
 h.render(Panel,props);request.resolve([tx(1,'TRADE','SEC','Big Ten'),tx(2,'FREE_AGENT','ACC','ACC'),tx(3,'FREE_AGENT','Big Ten','Big Ten')]);await settle();h.render(Panel,props);
 const input=()=>nodes(h.tree).find(n=>n.props?.role==='combobox');
 assert.ok(input());input().props.onFocus();input().props.onChange({target:{value:'big'}});h.render(Panel,props);
 assert.deepEqual(nodes(h.tree).filter(n=>n.props?.role==='option').map(text),['Big Ten']);
 input().props.onKeyDown({key:'Enter',preventDefault(){}});h.render(Panel,props);assert.ok(text(h.tree).includes('From 1'));assert.ok(text(h.tree).includes('From 3'));assert.ok(!text(h.tree).includes('From 2'));
 nodes(h.tree).find(n=>n.type==='button'&&text(n)==='Trades').props.onClick();h.render(Panel,props);assert.deepEqual(nodes(h.tree).filter(n=>n.type==='h2').map(text),['Week 1']);
 input().props.onFocus();input().props.onChange({target:{value:'ACC'}});h.render(Panel,props);
 nodes(h.tree).find(n=>n.props?.role==='option'&&text(n)==='ACC').props.onClick();h.render(Panel,props);assert.ok(text(h.tree).includes('No transactions match'));
 input().props.onFocus();h.render(Panel,props);nodes(h.tree).find(n=>n.props?.role==='option'&&text(n)==='All conferences').props.onClick();h.render(Panel,props);assert.ok(text(h.tree).includes('From 1'));h.dispose();
});
