import React from 'react';
import {
  ArrowRight, ArrowUpRight, BookOpen, Check, ChevronRight, Code2, Database,
  GitPullRequest, Github, Layers3, MessageSquare, Plug, Smartphone, Sparkles,
} from 'lucide-react';
import './landing.css';

const repository = 'https://github.com/willylatorre/bettergaming';
const docs = repository + '#readme';

function Mark() {
  return <span className="bg-mark" aria-hidden="true"><span/><span/><span/></span>;
}

function Wordmark() {
  return <a className="bg-wordmark" href="/" aria-label="BetterGaming home"><Mark/><span>bettergaming<span className="bg-domain">.dev</span></span></a>;
}

export function Header() {
  return <header className="bg-header bg-container">
    <Wordmark/>
    <nav aria-label="Main navigation">
      <a href="/games">Games</a>
      <a href="/#mcp">MCP</a>
      <a href="/#companion">Companion</a>
    </nav>
    <div className="bg-header-actions">
      <a className="bg-github" href={repository} aria-label="BetterGaming on GitHub"><Github size={20}/></a>
      <a className="bg-button bg-button-small bg-button-outline" href="/sign-in">Sign in <ArrowUpRight size={15}/></a>
    </div>
  </header>;
}

function Preview() {
  return <div className="bg-preview">
    <div className="bg-window">
      <div className="bg-window-top"><Mark/><span>BetterGaming</span><span className="bg-preview-label">Product preview</span></div>
      <div className="bg-window-body">
        <div className="bg-preview-sidebar" aria-hidden="true">
          <span className="bg-mini-label">MY GAMES</span>
          <div className="bg-mini-game"><span>FF</span><div>Final Fantasy<br/><small>Resonance</small></div></div>
          <span className="bg-mini-label">WORKSPACE</span>
          <div className="bg-mini-selected"><MessageSquare size={14}/> Chat</div>
          <div><BookOpen size={14}/> Player memory</div>
          <div><Database size={14}/> Knowledge</div>
        </div>
        <div className="bg-preview-chat">
          <div className="bg-preview-chat-head"><span>Game companion</span><span><i/> Knowledge connected</span></div>
          <div className="bg-question">Help me plan my next upgrade.</div>
          <div className="bg-response">
            <div className="bg-ai-icon"><Sparkles size={15}/></div>
            <div><span className="bg-response-title">Let's find your next move.</span><p>I'll use your game progress and curated sources to narrow down what matters most.</p></div>
          </div>
          <div className="bg-progress-card">
            <span className="bg-card-title">Your next steps <Layers3 size={15}/></span>
            <div><span><Check size={13}/></span> Review your current setup</div>
            <div><span className="bg-next-step">2</span> Explore available upgrades</div>
            <div><span className="bg-next-step">3</span> Compare the best options</div>
          </div>
          <div className="bg-preview-input">Ask about your game… <span><ArrowUpRight size={14}/></span></div>
        </div>
      </div>
    </div>
    <div className="bg-preview-caption"><span><i/> Source-backed assistance</span><span>Illustrative conversation</span></div>
  </div>;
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
          <h1>Better knowledge.<br/><em>Better gaming.</em></h1>
          <p>Game knowledge built to be shared. An AI companion built around the way you play.</p>
          <div className="bg-hero-actions">
            <a className="bg-button bg-button-primary" href="/games">Explore games <ArrowRight size={18}/></a>
            <a className="bg-button bg-button-text" href={repository}><Github size={19}/> View on GitHub</a>
          </div>
          <div className="bg-hero-note"><span className="bg-note-icon"><Check size={13}/></span> Open knowledge and MCP are the foundation.</div>
        </div>
        <Preview/>
      </section>
      <section id="knowledge" className="bg-section">
        <div className="bg-section-heading">
          <div><div className="bg-kicker"><span/> THE OPEN FOUNDATION</div><h2>Knowledge for everyone.</h2></div>
          <p>Building a better source of truth for games, with transparent contributions and tools that work with your own AI.</p>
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
        <p className="bg-open-note">The project is public on GitHub. Explicit open-source licensing and approved knowledge exports are <a href={repository + '/issues/1'}>on the roadmap</a>.</p>
      </section>
      <section id="companion" className="bg-companion">
        <div>
          <div className="bg-kicker"><span/> THE PERSONAL EXPERIENCE</div>
          <h2>Your game.<br/>Your next move.</h2>
          <p>The hosted companion is where your game knowledge meets your progress, preferences and conversations. A paid experience for the web and, in development, native mobile.</p>
          <a className="bg-button bg-button-primary" href="/app">Open the companion <ArrowRight size={18}/></a>
          <p className="bg-trial-note">Currently private access. A limited free trial and subscriptions are planned.</p>
        </div>
        <div className="bg-companion-list">
          <div><span><MessageSquare size={22}/></span><div><h3>Personalized AI chat</h3><p>Answers informed by your game and current progress.</p></div></div>
          <div><span><Layers3 size={22}/></span><div><h3>Persistent game memory</h3><p>Keep your context across conversations.</p></div></div>
          <div><span><Smartphone size={22}/></span><div><h3>Play anywhere</h3><p>Native iOS and Android companion in development.</p></div></div>
        </div>
      </section>
    </main>
    <footer className="bg-footer bg-container"><Wordmark/><span>Public project · Private preview</span><div><a href={repository + '/issues/11'}>Roadmap</a><a href={repository}>GitHub <ArrowUpRight size={14}/></a><a href="/sign-in">Sign in</a></div></footer>
  </div>;
}

export function NotFound() {
  return <div className="bg-landing"><Header/><main className="bg-container bg-not-found"><h1>Page not found.</h1><p>The page may be in development or no longer available.</p><a className="bg-button bg-button-primary" href="/">Back to BetterGaming <ArrowRight size={18}/></a></main></div>;
}
