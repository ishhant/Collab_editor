import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, MotionConfig, useReducedMotion } from 'motion/react';
import { PublicNav, PublicFooter } from '../components/PublicChrome';
import { LandingEditorVisual } from '../components/LandingEditorVisual';
import { CheckIcon, ChevronDownIcon, GitBranchIcon, LockIcon, MicIcon, UploadIcon } from '../components/Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

interface SystemLimits {
  baseWorkspaceLimit: number;
  maxInviteBonus: number;
  freeTotalStorageMb: number;
  plusTotalStorageMb: number;
}

const USE_CASES = [
  {
    title: 'Pair programming',
    desc: 'Edit the same branch together without screen-share blur or local setup delays.'
  },
  {
    title: 'Technical interviews',
    desc: 'Send an invite link to a multi-file repository and watch candidates code live.'
  },
  {
    title: 'Classrooms and workshops',
    desc: 'Share view-only demos, jump students to the active speaker, and distribute starter ZIPs.'
  },
  {
    title: 'Code reviews',
    desc: 'Inspect changed files, talk over push-to-talk, and commit straight back to GitHub.'
  }
];

const FAQS = [
  {
    q: 'Do collaborators need an account to join a workspace?',
    a: 'Yes. Both workspace owners and invited collaborators sign in with Google or GitHub so cursors, permissions, and edits stay tied to a real identity. Continuing with Google or GitHub creates your account automatically on first visit.'
  },
  {
    q: 'Which languages and file types does the editor support?',
    a: 'CoSync runs CodeMirror 6 with syntax highlighting for JavaScript, TypeScript, JSX, TSX, Python, HTML, CSS, JSON, and Markdown (including live Markdown preview), alongside plain-text files.'
  },
  {
    q: 'Who owns the code I write or import?',
    a: 'You retain full ownership of all code you create, upload by ZIP, link locally, or pull from GitHub. CoSync stores workspace files strictly to sync and serve your editing sessions and does not sell user data or code.'
  },
  {
    q: 'How does CoSync work for interviews and classrooms?',
    a: 'Every workspace supports invite-only access and Viewer or Editor roles. Instructors and interviewers can lock links to Viewer mode for read-only walkthroughs, grant Editor access to invited emails, and use Follow Speaker to keep everyone on the active line.'
  },
  {
    q: 'What happens if I hit the Free plan workspace limit?',
    a: 'Free accounts start with 2 workspaces and 10 MB of cloud storage, and you can earn bonus workspace slots by inviting friends. Plus removes the workspace limit and raises storage to 50 MB, free during early access.'
  }
];

export const LandingPage = () => {
  const prefersReduced = useReducedMotion();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [limits, setLimits] = useState<SystemLimits>({
    baseWorkspaceLimit: 2,
    maxInviteBonus: 3,
    freeTotalStorageMb: 10,
    plusTotalStorageMb: 50
  });

  useEffect(() => {
    document.title = 'CoSync — Collaborative Code Editor for Pair Programming and Interviews';
  }, []);

  useEffect(() => {
    fetch(`${API_URL}/api/system/status`)
      .then((res) => res.json())
      .then((data) => {
        if (data?.limits) {
          setLimits({
            baseWorkspaceLimit: typeof data.limits.baseWorkspaceLimit === 'number' ? data.limits.baseWorkspaceLimit : 2,
            maxInviteBonus: typeof data.limits.maxInviteBonus === 'number' ? data.limits.maxInviteBonus : 3,
            freeTotalStorageMb: typeof data.limits.freeTotalStorageMb === 'number' ? data.limits.freeTotalStorageMb : 10,
            plusTotalStorageMb: typeof data.limits.plusTotalStorageMb === 'number' ? data.limits.plusTotalStorageMb : 50
          });
        }
      })
      .catch(() => {
      });
  }, []);

  const enterMotion = prefersReduced
    ? undefined
    : {
        initial: { opacity: 1, y: 8 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] as const }
      };

  return (
    <MotionConfig reducedMotion="user">
      <div className="lp-shell">
        <PublicNav />

        <main>
          <section className="lp-hero">
            <div className="lp-container lp-hero-grid">
              <motion.div className="lp-hero-copy" {...enterMotion}>
                <h1 className="lp-h1">
                  Pair program and interview in shared code.
                </h1>
                <p className="lp-lede">
                  Open a cloud workspace in seconds with live cursors, push-to-talk voice, and two-way GitHub sync.
                </p>
                <div className="lp-hero-actions">
                  <Link to="/signin" className="lp-btn lp-btn--primary">
                    Start coding free
                  </Link>
                  <a href="#how-it-works" className="lp-btn lp-btn--secondary">
                    See how it works
                  </a>
                </div>
                <p className="lp-hero-note">
                  Free for {limits.baseWorkspaceLimit} workspaces. Plus is free during early access.
                </p>
              </motion.div>

              <motion.div
                initial={prefersReduced ? false : { opacity: 1, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                style={{ minWidth: 0 }}
              >
                <LandingEditorVisual />
              </motion.div>
            </div>
          </section>

          <section className="lp-usecase-strip" aria-label="Primary workflows">
            <div className="lp-container lp-usecase-grid">
              {USE_CASES.map((item) => (
                <div key={item.title} className="lp-usecase-item">
                  <h2 className="lp-usecase-title">{item.title}</h2>
                  <p className="lp-usecase-desc">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="features" className="lp-section">
            <div className="lp-container">
              <div className="lp-section-head">
                <h2 className="lp-h2">Built for live code sessions, not setup screens.</h2>
                <p className="lp-section-lead">
                  Every room combines a CodeMirror 6 editor, browser voice channel, repository sync, and access roles in one tab.
                </p>
              </div>

              <div className="lp-feature-list">
                <div className="lp-feature-row">
                  <div className="lp-feature-copy">
                    <h3 className="lp-h3">Live cursors with clean fade-away tags</h3>
                    <p>
                      Each collaborator gets a deterministic color across files and lines. Click any avatar in the room bar to jump straight to their active file and line.
                    </p>
                  </div>
                  <div className="lp-feature-visual">
                    <div className="lp-graphite-box" style={{ fontFamily: 'var(--lp-font-mono)', fontSize: '12.5px', lineHeight: 1.75 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', marginBottom: '8px', borderBottom: '1px solid var(--lp-graphite-rule)', fontFamily: 'var(--lp-font-body)', fontSize: '12px', color: 'var(--lp-graphite-muted)' }}>
                        <span>src/auth.ts</span>
                        <span>2 cursors active</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '2px 6px', borderRadius: '4px', backgroundColor: 'var(--lp-graphite-2)' }}>
                        <span style={{ color: 'var(--lp-graphite-muted)', width: '16px' }}>14</span>
                        <span>const token = verifySession(req.headers);</span>
                        <span className="lp-presence-tag" style={{ backgroundColor: 'var(--lp-cursor-ishant)' }}>Ishant</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '2px 6px', marginTop: '4px' }}>
                        <span style={{ color: 'var(--lp-graphite-muted)', width: '16px' }}>15</span>
                        <span>if (!token) return res.status(401).end();</span>
                        <span className="lp-presence-tag" style={{ backgroundColor: 'var(--lp-cursor-riya)' }}>Riya</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lp-feature-row lp-feature-row--flip">
                  <div className="lp-feature-copy">
                    <h3 className="lp-h3">Push-to-talk voice and Follow Speaker</h3>
                    <p>
                      Join muted by default and hold <span className="lp-kbd">Space</span> or <span className="lp-kbd">Alt+Space</span> inside the editor to speak. Turn on Follow to jump automatically to whoever is talking during walkthroughs or classes.
                    </p>
                  </div>
                  <div className="lp-feature-visual">
                    <div className="lp-surface-box" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <span className="lp-status-indicator" />
                        <span style={{ fontSize: '13.5px', fontWeight: 500, color: 'var(--lp-ink)' }}>Voice connected</span>
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '6px', backgroundColor: 'var(--lp-success-wash)', color: 'var(--lp-success-ink)', fontSize: '12.5px', fontWeight: 500 }}>
                          <MicIcon size={13} />
                          <span>PTT active</span>
                        </span>
                        <span style={{ padding: '5px 10px', borderRadius: '6px', backgroundColor: 'var(--lp-accent-wash)', color: 'var(--lp-accent)', fontSize: '12.5px', fontWeight: 500 }}>
                          Follow on
                        </span>
                      </div>
                      <div style={{ width: '100%', paddingTop: '10px', borderTop: '1px solid var(--lp-rule)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12.5px', color: 'var(--lp-muted)' }}>
                        <span>Speaker highlight synced to line 15</span>
                        <span className="lp-kbd">Alt+Space</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lp-feature-row">
                  <div className="lp-feature-copy">
                    <h3 className="lp-h3">Two-way GitHub import, branch switch, and push</h3>
                    <p>
                      Import any connected repository by branch, review added and modified files in the Source Control panel, pull remote updates, and commit changes directly back to GitHub.
                    </p>
                  </div>
                  <div className="lp-feature-visual">
                    <div className="lp-surface-box" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500, color: 'var(--lp-ink)', fontFamily: 'var(--lp-font-mono)' }}>
                          <GitBranchIcon size={14} color="var(--lp-accent)" />
                          <span>feat/interview-task</span>
                        </span>
                        <span style={{ fontSize: '12px', color: 'var(--lp-muted)' }}>2 changed files</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--lp-paper)', border: '1px solid var(--lp-rule)', fontFamily: 'var(--lp-font-mono)', fontSize: '12.5px' }}>
                        <span>src/rateLimiter.ts</span>
                        <span style={{ color: 'var(--lp-success-ink)' }}>+18 -4</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--lp-paper)', border: '1px solid var(--lp-rule)', fontFamily: 'var(--lp-font-mono)', fontSize: '12.5px' }}>
                        <span>tests/limiter.test.ts</span>
                        <span style={{ color: 'var(--lp-success-ink)' }}>+24 -0</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lp-feature-row lp-feature-row--flip">
                  <div className="lp-feature-copy">
                    <h3 className="lp-h3">ZIP archive upload and local folder bridge</h3>
                    <p>
                      Drop a project ZIP and CoSync automatically skips <code style={{ fontFamily: 'var(--lp-font-mono)', fontSize: '13.5px' }}>node_modules</code>, <code style={{ fontFamily: 'var(--lp-font-mono)', fontSize: '13.5px' }}>.git</code>, and binaries, or link a local directory in Chromium browsers for live two-way file sync.
                    </p>
                  </div>
                  <div className="lp-feature-visual">
                    <div className="lp-surface-box" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', fontWeight: 500, color: 'var(--lp-ink)' }}>
                          <UploadIcon size={15} color="var(--lp-accent)" />
                          <span>starter-lab.zip</span>
                        </span>
                        <span style={{ fontSize: '12.5px', fontFamily: 'var(--lp-font-mono)', color: 'var(--lp-muted)' }}>18 files</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', fontSize: '12.5px' }}>
                        <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--lp-paper)', border: '1px solid var(--lp-rule)' }}>
                          <div style={{ color: 'var(--lp-muted)', fontSize: '11.5px' }}>Extracted</div>
                          <div style={{ fontWeight: 600, fontFamily: 'var(--lp-font-mono)' }}>248 KB</div>
                        </div>
                        <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--lp-paper)', border: '1px solid var(--lp-rule)' }}>
                          <div style={{ color: 'var(--lp-muted)', fontSize: '11.5px' }}>Skipped</div>
                          <div style={{ fontWeight: 600, fontFamily: 'var(--lp-font-mono)' }}>node_modules</div>
                        </div>
                        <div style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--lp-paper)', border: '1px solid var(--lp-rule)' }}>
                          <div style={{ color: 'var(--lp-muted)', fontSize: '11.5px' }}>Local bridge</div>
                          <div style={{ fontWeight: 600 }}>Two-way</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lp-feature-row">
                  <div className="lp-feature-copy">
                    <h3 className="lp-h3">Invite-only sharing with Viewer and Editor roles</h3>
                    <p>
                      Lock rooms to invited email addresses, switch between read-only Viewer links for lectures and Editor links for pairing, or revoke and reset an invite link in one click.
                    </p>
                  </div>
                  <div className="lp-feature-visual">
                    <div className="lp-surface-box" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13.5px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 500, color: 'var(--lp-ink)' }}>
                          <LockIcon size={14} color="var(--lp-accent)" />
                          <span>Link access</span>
                        </span>
                        <span style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--lp-rule)', backgroundColor: 'var(--lp-paper)', fontSize: '12.5px' }}>
                          Invited only
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13.5px' }}>
                        <span style={{ color: 'var(--lp-ink-2)' }}>Default permission</span>
                        <span style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--lp-rule)', backgroundColor: 'var(--lp-paper)', fontSize: '12.5px' }}>
                          Viewer / Editor
                        </span>
                      </div>
                      <div style={{ paddingTop: '8px', borderTop: '1px solid var(--lp-rule)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12.5px', color: 'var(--lp-muted)' }}>
                        <span>cosync.app/join/x8k2m9</span>
                        <span style={{ color: 'var(--lp-accent)', fontWeight: 500 }}>Reset link</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section id="how-it-works" className="lp-section lp-section--tinted">
            <div className="lp-container">
              <div className="lp-section-head">
                <h2 className="lp-h2">From empty browser tab to shared session in three steps.</h2>
                <p className="lp-section-lead">
                  No CLI installs, no container warm-ups, and no screenshots pasted into chat.
                </p>
              </div>

              <div className="lp-steps-grid">
                <div className="lp-step">
                  <div className="lp-step-num">01</div>
                  <h3 className="lp-h3">Create or import a workspace</h3>
                  <p>
                    Start blank, launch a React, HTML/CSS/JS, or Python starter, upload a ZIP archive, or pull a branch from GitHub.
                  </p>
                </div>
                <div className="lp-step">
                  <div className="lp-step-num">02</div>
                  <h3 className="lp-h3">Share an invite link</h3>
                  <p>
                    Set access to Invited only or Anyone with the link, choose Editor or Viewer permissions, and copy the short join URL.
                  </p>
                </div>
                <div className="lp-step">
                  <div className="lp-step-num">03</div>
                  <h3 className="lp-h3">Code and talk together</h3>
                  <p>
                    Watch live cursors as teammates edit, hold Space for push-to-talk voice, and push commits or download a ZIP when done.
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section id="pricing" className="lp-section">
            <div className="lp-container">
              <div className="lp-section-head">
                <h2 className="lp-h2">Start free, expand when you need more workspaces.</h2>
                <p className="lp-section-lead">
                  Every account gets live cursor sync, push-to-talk voice, ZIP import, and two-way GitHub integration.
                </p>
              </div>

              <div className="lp-pricing-grid">
                <div className="lp-plan">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <h3 className="lp-h3">Free</h3>
                    <div className="lp-plan-price">$0</div>
                    <p style={{ margin: 0, fontSize: '14.5px', color: 'var(--lp-ink-2)' }}>
                      Built for individual interviews, pair sessions, and quick code walkthroughs.
                    </p>
                    <ul className="lp-plan-list" style={{ marginTop: '8px' }}>
                      <li>
                        <CheckIcon size={16} color="var(--lp-accent)" />
                        <span>{limits.baseWorkspaceLimit} active cloud workspaces (earn up to {limits.maxInviteBonus} extra via referrals)</span>
                      </li>
                      <li>
                        <CheckIcon size={16} color="var(--lp-accent)" />
                        <span>{limits.freeTotalStorageMb}&nbsp;MB total project storage for source files and starter repos</span>
                      </li>
                      <li>
                        <CheckIcon size={16} color="var(--lp-accent)" />
                        <span>Live cursors, push-to-talk voice, ZIP import, and GitHub sync</span>
                      </li>
                    </ul>
                  </div>
                  <Link to="/signin" className="lp-btn lp-btn--secondary" style={{ width: '100%' }}>
                    Start on Free
                  </Link>
                </div>

                <div className="lp-plan lp-plan--featured">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <h3 className="lp-h3">Plus</h3>
                      <span style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--lp-accent)', backgroundColor: 'var(--lp-accent-wash)', padding: '3px 10px', borderRadius: '999px' }}>
                        Early Access
                      </span>
                    </div>
                    <div className="lp-plan-price">Free during early access</div>
                    <p style={{ margin: 0, fontSize: '14.5px', color: 'var(--lp-ink-2)' }}>
                      Built for frequent pairing, multi-repo engineering teams, and teaching cohorts.
                    </p>
                    <ul className="lp-plan-list" style={{ marginTop: '8px' }}>
                      <li>
                        <CheckIcon size={16} color="var(--lp-accent)" />
                        <span>Unlimited cloud workspaces for classes, cohorts, and repositories</span>
                      </li>
                      <li>
                        <CheckIcon size={16} color="var(--lp-accent)" />
                        <span>{limits.plusTotalStorageMb}&nbsp;MB total project storage across larger codebases</span>
                      </li>
                      <li>
                        <CheckIcon size={16} color="var(--lp-accent)" />
                        <span>Full invite-only controls, role switching, and local folder bridge</span>
                      </li>
                    </ul>
                  </div>
                  <Link to="/signin" className="lp-btn lp-btn--primary" style={{ width: '100%' }}>
                    Start coding free
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <section id="faq" className="lp-section lp-section--tinted">
            <div className="lp-container">
              <h2 className="lp-h2" style={{ marginBottom: 'var(--space-lg)' }}>Common questions</h2>

              <div className="lp-faq-list">
                {FAQS.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={item.q} className="lp-faq-item">
                      <button
                        type="button"
                        className="lp-faq-trigger"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                      >
                        <span>{item.q}</span>
                        <ChevronDownIcon
                          size={18}
                          color="var(--lp-muted)"
                          style={{
                            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                            transition: 'transform 180ms ease'
                          }}
                        />
                      </button>
                      {isOpen && <p className="lp-faq-answer">{item.a}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </main>

        <PublicFooter />
      </div>
    </MotionConfig>
  );
};
