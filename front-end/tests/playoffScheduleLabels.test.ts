import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,settle,nodes,text} from './helpers/leagueContextHarness.ts';

test('schedule carries playoff metadata into the matchup color and wins-only explanation',async()=>{
 const h=fixture();let id=0;h.react.useId=()=>`id-${id++}`;
 const Page=h.load('src/components/League/LeagueScheduleTabs.tsx',{
  '../../hooks/useTeamPerformance':{useTeamPerformance:()=>({teams:{},failed:false})},
  '../../api/schedule':{getScheduleForMemberForWeek:async()=>({
   ownedTeams:[{teamId:1,teamName:'Owned',tier:1,conferenceName:'Conference'}],
   week:{weekNumber:20,startDate:'2020-12-21T00:00:00Z',endDate:'2020-12-27T23:59:59Z'},
   games:[{id:1,externalGameId:'game',sportId:2,date:'2020-12-22T18:00:00Z',ownsHome:true,ownsAway:false,
    homeTeamId:1,homeTeamName:'Owned',awayTeamId:2,awayTeamName:'Opponent',homeTeamTier:1,awayTeamTier:3,
    homeScore:10,awayScore:18,memberPointDiff:0,broadcast:null,
    tierAdjustment:{applied:true,tone:'red',tierGap:2,minimumTierGap:2,explanation:'Lost by 8 → -16 points.'},
    tournamentAdjustment:{positiveOnly:true,multiplier:1,scoringMargin:0}}],
  })},
 },{window:{matchMedia:()=>({matches:false})}}).LeagueScheduleTabs;
 const props={leagueId:33,currentMemberId:1,members:[{id:1,teamName:'My squad'}],initialWeekNumber:20,timeZone:'UTC'};
 h.render(Page,props);await settle();h.render(Page,props);await settle();h.render(Page,props);
 assert.ok(nodes(h.tree).some(n=>n.props?.className?.includes('league-schedule__cell-opponent--blue')));
 assert.match(text(h.tree),/Wins earn points; losses don’t subtract points/);
 assert.doesNotMatch(text(h.tree),/-16/);
 h.dispose();
});
