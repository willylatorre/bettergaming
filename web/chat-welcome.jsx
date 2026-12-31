import React from 'react';
import {ArrowRight} from 'lucide-react';
import {GameLogo} from './game-logo.jsx';
import {welcomeSuggestions} from './chat-welcome.mjs';
import './chat-welcome.css';

export function ChatWelcome({game,progress,onSend,busy}){
 const savedProgress=typeof progress==='string'?progress.trim():'';
 return <section className="chat-welcome" aria-label={'Start a conversation about '+game.title}>
  <GameLogo game={game} large/>
  <h1>{game.title}</h1>
  {savedProgress?<div className="chat-welcome-progress"><span>Saved progress</span><p>{savedProgress}</p></div>
   :<p className="chat-welcome-intro">Where are you in the game? Share your progress or choose a question to get started.</p>}
  <div className="chat-welcome-questions">{welcomeSuggestions(game,savedProgress).map(item=>
   <button type="button" key={item.label} disabled={busy} onClick={()=>onSend(item.prompt)}>
    <span>{item.label}</span><ArrowRight size={17} aria-hidden="true"/>
   </button>)}</div>
 </section>;
}
