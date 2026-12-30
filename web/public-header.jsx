import React from 'react';
import {Github,ArrowUpRight} from 'lucide-react';
import {Mark} from './mark.jsx';
import './landing.css';
const repository = 'https://github.com/willylatorre/bettergaming';
export function Wordmark() {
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

