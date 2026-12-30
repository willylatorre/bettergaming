import React from 'react';
import {
  ArrowRight, ArrowUpRight, BookOpen, Check, ChevronRight, Code2, Database,
  GitPullRequest, Github, Layers3, MessageSquare, Plug, Smartphone, Sparkles,
} from 'lucide-react';
import './landing.css';

const repository = 'https://github.com/willylatorre/bettergaming';
const docs = repository + '#readme';

export function Mark() {
  return <span className="bg-mark" aria-hidden="true"><span/><span/><span/></span>;
}

function Wordmark() {
  return <a className="bg-wordmark" href="/" aria-label="BetterGaming home"><Mark/><span>bettergaming<span className="bg-domain">.dev</span></span></a>;
}

export function Header({signedIn=false}) {
  return <header className="bg-header bg-container">
    <Wordmark/>
    <nav aria-label="Main navigation">
      <a href="/games">Games</a>
      <a href="/contributions">Contributions</a>
      <a href="/#mcp">MCP</a>
      <a href="/#companion">Companion</a>
      <a href="/pricing">Pricing</a>
    </nav>
    <div className="bg-header-actions">
      <a className="bg-github" href={repository} aria-label="BetterGaming on GitHub"><Github size={20}/></a>
      <a className="bg-button bg-button-small bg-button-outline" href={signedIn?"/app":"/sign-in"}>{signedIn?"My library":"Sign in"} <ArrowUpRight size={15}/> </a>
    </div>
  </header>;
}

const PreviewUI=React.lazy(()=>import('./game-ui.jsx').then(m=>({default:m.Generative})));
const exampleSpec=(type,props)=>({root:'root',elements:{root:{type:'Stack',props:{},children:['block-1']},'block-1':{type,props,children:[]}}});
const build=exampleSpec('PartyBuild',{title:'Balanced party build',members:[{name:'Arin',role:'Vanguard',equipment:['Iron shield','Guard rune'],notes:'Keep enemies away from your healer.'},{name:'Lyra',role:'Support',equipment:['Healing staff','Mana charm'],notes:'Save recovery for the second phase.'}]});
const boss=exampleSpec('BossStrategy',{title:'Stone Guardian strategy',phases:[{name:'Phase 1 · Break its guard',details:['Dodge the slam, then strike during recovery.','Save stamina for the charge.']},{name:'Phase 2 · Stay mobile',details:['Move away from the glowing ground.','Attack after the final shockwave.']}]});
function Phone({question,answer,spec,variant}){
 return <div className={'bg-phone '+variant}><div className="phone-status"><span>9:41</span><span>● ● ▰</span></div><div className="phone-head"><Mark/><div><strong>BetterGaming</strong><small>Adventure companion</small></div><Sparkles size={15}/></div><div className="phone-content"><div className="phone-question">{question}</div><p className="phone-answer">{answer}</p><React.Suspense fallback={<div className="phone-loading"/>}><PreviewUI ui={spec}/></React.Suspense><div className="phone-source"><BookOpen size={12}/> Game knowledge</div></div><div className="phone-input">Ask about your game… <span><ArrowUpRight size={14}/></span></div><div className="phone-home"/></div>;
}
function Preview(){
 return <div className="bg-mobile-preview"><div className="bg-phones"><Phone variant="phone-build" question="What's the best party build?" answer="Try a balanced setup that keeps your support safe." spec={build}/><Phone variant="phone-boss" question="How do I defeat the Stone Guardian?" answer="Watch for its recovery windows. Here's the phase-by-phase plan." spec={boss}/></div><p className="bg-phone-caption">Mobile concept · Illustrative game data, real response components</p></div>;
}

function KnowledgeIllustration() {
  return <div className="bg-knowledge-visual">
    <div className="bg-visual-top"><BookOpen size={18}/><span>Game knowledge</span><small>Markdown</small></div>
    <div className="bg-knowledge-row"><span className="bg-file-icon"><Layers3 size={18}/></span><div><strong>Progression</strong><small>Guides and mechanics</small></div><ChevronRight size={16}/></div>
    <div className="bg-knowledge-row"><span className="bg-file-icon"><Database size={18}/></span><div><strong>Game systems</strong><small>Reference material</small></div><ChevronRight size={16}/></div>
    <div className="bg-review-row"><GitPullRequest size={17}/><span>Community proposal</span><span className="bg-review-status">Review workflow</span></div>
  </div>;
}

function MCPIllustration() {
  return <div className="bg-mcp-visual">
    <div className="bg-visual-top"><Plug size={18}/><span>MCP connection</span></div>
    <div className="bg-mcp-line"><span className="bg-mcp-node"><Code2 size={25}/><small>Your AI client</small></span><span className="bg-connection"><i/><i/><i/></span><span className="bg-mcp-node"><Database size={25}/><small>Game knowledge</small></span></div>
    <div className="bg-endpoint"><span>ENDPOINT</span><code>https://bettergaming.dev/mcp</code></div>
  </div>;
}

export function Landing() {
  return <div className="bg-landing">
    <a className="bg-skip" href="#main-content">Skip to content</a>
    <Header/>
    <main id="main-content" className="bg-container">
      <section className="bg-hero">
        <div className="bg-hero-copy">
          <div className="bg-kicker"><span/> OPEN KNOWLEDGE + MCP</div>
          <h1>Gaming knowledge.<br/><em>Built for agents.</em></h1>
          <p>A community-reviewed database of game guides, mechanics and trusted sources, designed for AI agents. Connect your own assistant through MCP, or take BetterGaming with you as a mobile-first companion.</p>
          <div className="bg-hero-actions">
            <a className="bg-button bg-button-primary" href="/games">Explore games <ArrowRight size={18}/></a>
            <a className="bg-button bg-button-text" href={repository}><Github size={19}/> View on GitHub</a>
          </div>
          <div className="bg-hero-note"><span className="bg-note-icon"><Check size={13}/></span> Public knowledge. Your AI of choice.</div>
        </div>
        <Preview/>
      </section>
      <section id="knowledge" className="bg-section">
        <div className="bg-section-heading">
          <div><div className="bg-kicker"><span/> THE OPEN FOUNDATION</div><h2>A database your agent can actually use.</h2></div>
          <p>Structured, versioned game knowledge that agents can retrieve, cite and use to answer questions about builds, quests and bosses.</p>
        </div>
        <div className="bg-feature-grid">
          <article className="bg-feature">
            <div className="bg-feature-icon"><BookOpen size={22}/></div>
            <h3>Knowledge Hub</h3>
            <p>Community-reviewed game guides, source links and versioned updates. Browse the public game library and propose changes for community review.</p>
            <KnowledgeIllustration/>
            <a className="bg-feature-link" href="/games">Browse community games <ArrowUpRight size={16}/></a>
          </article>
          <article className="bg-feature" id="mcp">
            <div className="bg-feature-icon"><Plug size={22}/></div>
            <h3>Bring your own AI</h3>
            <p>Connect a compatible AI client through the Model Context Protocol. Read curated game knowledge without sharing your private conversations.</p>
            <MCPIllustration/>
            <a className="bg-feature-link" href={docs}>Read the MCP setup docs <ArrowUpRight size={16}/></a>
          </article>
        </div>
        <p className="bg-open-note">The project is public on GitHub. Browse and export published game knowledge. See the <a href={repository + '/issues/1'}>open knowledge roadmap</a>.</p>
      </section>
      <section id="companion" className="bg-companion">
        <div>
          <div className="bg-kicker"><span/> THE PERSONAL EXPERIENCE</div>
          <h2>Your game.<br/>Your next move.</h2>
          <p>The hosted companion is where your game knowledge meets your progress, preferences and conversations. Available on web now, with a native mobile app in development.</p>
          <div className="bg-hero-actions">
            <a className="bg-button bg-button-primary" href="/app">Open the companion <ArrowRight size={18}/></a>
            <a className="bg-button bg-button-text" href="/pricing">Self-host vs hosted chat <ArrowUpRight size={16}/></a>
          </div>
          <p className="bg-trial-note">Free during early testing. Registration and paid plans are planned; no payment is required today.</p>
        </div>
        <div className="bg-companion-list">
          <div><span><MessageSquare size={22}/></span><div><h3>Personalized AI chat</h3><p>Answers informed by your game and current progress.</p></div></div>
          <div><span><Layers3 size={22}/></span><div><h3>Persistent game memory</h3><p>Keep your context across conversations.</p></div></div>
          <div><span><Smartphone size={22}/></span><div><h3>Play anywhere</h3><p>Native iOS and Android companion in development.</p></div></div>
        </div>
      </section>
    </main>
    <Footer/>
  </div>;
}

function Footer() {
  return <footer className="bg-footer bg-container"><Wordmark/><span>Public project · Hosted chat free during testing</span><div><a href="/pricing">Pricing &amp; chat</a><a href={repository + '/issues/11'}>Roadmap</a><a href={repository}>GitHub <ArrowUpRight size={14}/></a><a href="/sign-in">Sign in</a></div></footer>;
}

export function Pricing() {
  return <div className="bg-landing">
    <a className="bg-skip" href="#main-content">Skip to content</a>
    <Header/>
    <main id="main-content" className="bg-container">
      <section className="bg-pricing-hero">
        <div className="bg-kicker"><span/> SELF-HOST OR USE THE HOSTED COMPANION</div>
        <h1>Two ways to use <em>BetterGaming.</em></h1>
        <p>Run the open-source project yourself with your own model key, or use the hosted companion at bettergaming.dev. Public knowledge is open either way.</p>
        <div className="bg-status-note"><Check size={15}/> The hosted companion is free during early testing.</div>
      </section>
      <section className="bg-section">
        <div className="bg-feature-grid bg-pricing-grid">
          <article className="bg-feature bg-plan-card">
            <div className="bg-feature-icon"><Github size={22}/></div>
            <div className="bg-kicker"><span/> OPEN SOURCE · SELF-HOST</div>
            <h3>Run it yourself</h3>
            <p>BetterGaming is open source under the MIT license, and published community knowledge is openly available. Run your own instance with your own OpenRouter API key.</p>
            <ul className="bg-plan-list">
              <li><Check size={15}/> Open source code and public community knowledge</li>
              <li><Check size={15}/> Configure <code>OPENROUTER_API_KEY</code> and <code>DEPLOYMENT_MODE=self-hosted</code></li>
              <li><Check size={15}/> No trials, quotas or hosted plan gates</li>
            </ul>
            <div className="bg-plan-actions">
              <a className="bg-button bg-button-primary" href={docs}>Self-host setup <ArrowUpRight size={16}/></a>
              <a className="bg-feature-link" href="/games">Browse community games <ArrowRight size={16}/></a>
            </div>
          </article>
          <article className="bg-feature bg-plan-card">
            <div className="bg-feature-icon"><MessageSquare size={22}/></div>
            <div className="bg-kicker"><span/> HOSTED · BETTERGAMING.DEV</div>
            <h3>Use the hosted companion</h3>
            <p>Sign in with an account to chat about games with answers grounded in community knowledge plus your own progress and preferences. A native mobile app is in development.</p>
            <ul className="bg-plan-list">
              <li><Check size={15}/> Personalized AI chat for the web</li>
              <li><Check size={15}/> Registration and paid plans are planned</li>
              <li><Check size={15}/> Existing accounts can sign in today</li>
            </ul>
            <div className="bg-plan-actions">
              <a className="bg-button bg-button-primary" href="/sign-in">Sign in to chat <ArrowRight size={16}/></a>
              <a className="bg-feature-link" href="/games">Explore public knowledge <ArrowRight size={16}/></a>
            </div>
          </article>
        </div>
      </section>
      <section className="bg-section bg-pricing-status">
        <div className="bg-section-heading">
          <div><div className="bg-kicker"><span/> CURRENT STATUS</div><h2>Free while we test things out.</h2></div>
          <p>No checkout, subscription or card is required today. We will announce pricing and public registration before charging anyone.</p>
        </div>
        <p className="bg-open-note">Public knowledge, game pages, JSON exports and the community MCP endpoint remain free and need no account. <a href="/games">Browse games</a> or <a href={repository + '/blob/main/docs/mcp.md'}>read the MCP docs</a>.</p>
      </section>
    </main>
    <Footer/>
  </div>;
}

export function NotFound() {
  return <div className="bg-landing"><Header/><main className="bg-container bg-not-found"><h1>Page not found.</h1><p>The page may be in development or no longer available.</p><a className="bg-button bg-button-primary" href="/">Back to BetterGaming <ArrowRight size={18}/></a></main></div>;
}
