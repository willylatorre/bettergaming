export function welcomeSuggestions(game,progress=''){
 const title=game.title||'this game',hasProgress=Boolean(String(progress||'').trim());
 return [
  hasProgress?{label:'Plan my next step',prompt:'Based on my saved progress in '+title+', what should I prioritize next? Avoid spoilers beyond my current progress.'}:{label:'Find a starting point',prompt:'Help me get started with '+title+'. Ask where I am in the game before recommending next steps.'},
  {label:'Understand the mechanics',prompt:'Explain the most useful core mechanics in '+title+'. Keep it practical and spoiler-free.'},
  {label:'Find useful upgrades',prompt:'Help me find useful upgrades in '+title+' that fit my current progress. Ask for any missing details first.'},
  {label:'Get past a challenge',prompt:'Help me with a challenge in '+title+'. Ask what I am stuck on and what I have tried.'}
 ];
}
