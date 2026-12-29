import { useState, useEffect } from 'react';
import { CloseIcon, CheckIcon, EditIcon } from './Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

export interface InterviewActivityEntry {
  id: string;
  eventType: string;
  message: string;
  actorName?: string;
  timestamp: string;
}

interface InterviewPanelProps {
  roomId: string;
  token: string;
  isOwner: boolean;
  promptMarkdown: string;
  onPromptUpdated: (next: string) => void;
  liveActivity: InterviewActivityEntry[];
  onClose: () => void;
}

const REC_OPTIONS = [
  { id: 'strong_yes', label: 'Strong Yes' },
  { id: 'yes', label: 'Yes' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'no', label: 'No' },
  { id: 'strong_no', label: 'Strong No' }
] as const;

const renderPromptBlocks = (text: string) => {
  const lines = (text || '').split('\n');
  const nodes: React.ReactNode[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  const pushCode = (key: string) => {
    nodes.push(
      <pre
        key={key}
        style={{
          margin: '8px 0',
          padding: '10px 12px',
          borderRadius: '6px',
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: '12px',
          overflowX: 'auto',
          whiteSpace: 'pre-wrap'
        }}
      >
        {codeLines.join('\n')}
      </pre>
    );
    codeLines = [];
  };

  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        inCode = false;
        pushCode(`code-${idx}`);
      } else {
        inCode = true;
        codeLines = [];
      }
      return;
    }
    if (inCode) {
      codeLines.push(line);
      return;
    }
    if (line.startsWith('### ')) {
      nodes.push(<h4 key={idx} style={{ margin: '12px 0 4px', fontSize: '13px', fontWeight: 600 }}>{line.slice(4)}</h4>);
    } else if (line.startsWith('## ')) {
      nodes.push(<h3 key={idx} style={{ margin: '12px 0 6px', fontSize: '15px', fontWeight: 600 }}>{line.slice(3)}</h3>);
    } else if (line.startsWith('# ')) {
      nodes.push(<h2 key={idx} style={{ margin: '10px 0 6px', fontSize: '16px', fontWeight: 600 }}>{line.slice(2)}</h2>);
    } else if (line.trim().startsWith('- ')) {
      nodes.push(
        <div key={idx} style={{ display: 'flex', gap: '8px', margin: '3px 0', fontSize: '13px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          <span>•</span>
          <span>{line.trim().slice(2)}</span>
        </div>
      );
    } else if (!line.trim()) {
      nodes.push(<div key={idx} style={{ height: '6px' }} />);
    } else {
      nodes.push(
        <p key={idx} style={{ margin: '4px 0', fontSize: '13px', lineHeight: 1.6, color: 'var(--text-secondary)' }}>
          {line}
        </p>
      );
    }
  });

  if (inCode && codeLines.length > 0) {
    pushCode('code-end');
  }

  return nodes;
};

export const InterviewPanel = ({
  roomId,
  token,
  isOwner,
  promptMarkdown,
  onPromptUpdated,
  liveActivity,
  onClose
}: InterviewPanelProps) => {
  const [activeTab, setActiveTab] = useState<'prompt' | 'notes' | 'activity'>('prompt');
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [promptDraft, setPromptDraft] = useState(promptMarkdown);
  const [isSavingPrompt, setIsSavingPrompt] = useState(false);

  const [notes, setNotes] = useState('');
  const [ratings, setRatings] = useState({ problemSolving: 0, codeQuality: 0, communication: 0 });
  const [recommendation, setRecommendation] = useState('');
  const [initialActivity, setInitialActivity] = useState<InterviewActivityEntry[]>([]);
  const [evalLoaded, setEvalLoaded] = useState(false);
  const [isSavingEval, setIsSavingEval] = useState(false);
  const [evalSavedMsg, setEvalSavedMsg] = useState('');

  useEffect(() => {
    if (!isOwner || !roomId || !token) return;
    let active = true;
    fetch(`${API_URL}/api/interviews/${roomId}/evaluation`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data.evaluation) return;
        setNotes(data.evaluation.notes || '');
        setRatings(data.evaluation.ratings || { problemSolving: 0, codeQuality: 0, communication: 0 });
        setRecommendation(data.evaluation.recommendation || '');
        setInitialActivity(Array.isArray(data.evaluation.activityLog) ? data.evaluation.activityLog : []);
        setEvalLoaded(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOwner, roomId, token]);

  const handleSavePrompt = async () => {
    setIsSavingPrompt(true);
    try {
      const res = await fetch(`${API_URL}/api/interviews/${roomId}/prompt`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ promptMarkdown: promptDraft })
      });
      if (res.ok) {
        onPromptUpdated(promptDraft);
        setEditingPrompt(false);
      }
    } finally {
      setIsSavingPrompt(false);
    }
  };

  const handleSaveEvaluation = async () => {
    if (!isOwner) return;
    setIsSavingEval(true);
    setEvalSavedMsg('');
    try {
      const res = await fetch(`${API_URL}/api/interviews/${roomId}/evaluation`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ notes, ratings, recommendation })
      });
      if (res.ok) {
        setEvalSavedMsg('Saved privately');
        setTimeout(() => setEvalSavedMsg(''), 2000);
      }
    } finally {
      setIsSavingEval(false);
    }
  };

  const mergedActivity = (() => {
    const seen = new Set<string>();
    const all = [...initialActivity, ...liveActivity];
    const deduped: InterviewActivityEntry[] = [];
    for (const item of all) {
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      deduped.push(item);
    }
    return deduped.slice(-80).reverse();
  })();

  return (
    <aside style={{
      width: '340px',
      maxWidth: '42vw',
      borderLeft: '1px solid var(--border)',
      backgroundColor: 'var(--surface)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      flexShrink: 0
    }}>
      <div style={{
        height: '38px',
        padding: '0 10px',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '6px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button
            type="button"
            onClick={() => setActiveTab('prompt')}
            className={activeTab === 'prompt' ? 'cs-btn-secondary' : 'cs-btn-ghost'}
            style={{ height: '26px', padding: '0 9px', fontSize: '12px' }}
          >
            Prompt
          </button>
          {isOwner && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('notes')}
                className={activeTab === 'notes' ? 'cs-btn-secondary' : 'cs-btn-ghost'}
                style={{ height: '26px', padding: '0 9px', fontSize: '12px' }}
              >
                Notes (Private)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('activity')}
                className={activeTab === 'activity' ? 'cs-btn-secondary' : 'cs-btn-ghost'}
                style={{ height: '26px', padding: '0 9px', fontSize: '12px' }}
              >
                Activity
              </button>
            </>
          )}
        </div>
        <button type="button" onClick={onClose} className="cs-btn-ghost" aria-label="Close interview panel" style={{ height: '26px', padding: '0 6px' }}>
          <CloseIcon size={14} />
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '14px' }}>
        {activeTab === 'prompt' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {isOwner && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>Visible to candidate</span>
                {!editingPrompt ? (
                  <button
                    type="button"
                    onClick={() => { setPromptDraft(promptMarkdown); setEditingPrompt(true); }}
                    className="cs-btn-secondary"
                    style={{ height: '26px', padding: '0 10px', fontSize: '12px' }}
                  >
                    <EditIcon size={12} />
                    <span>Edit / Add Follow-up</span>
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => { setEditingPrompt(false); setPromptDraft(promptMarkdown); }}
                      className="cs-btn-ghost"
                      style={{ height: '26px', padding: '0 8px', fontSize: '12px' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSavingPrompt}
                      onClick={handleSavePrompt}
                      className="cs-btn-primary"
                      style={{ height: '26px', padding: '0 10px', fontSize: '12px' }}
                    >
                      <CheckIcon size={12} />
                      <span>{isSavingPrompt ? 'Saving...' : 'Push Update'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {editingPrompt ? (
              <textarea
                value={promptDraft}
                onChange={(e) => setPromptDraft(e.target.value)}
                className="cs-input"
                rows={14}
                style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: '12.5px', lineHeight: 1.55, padding: '10px' }}
              />
            ) : promptMarkdown.trim() ? (
              <div>{renderPromptBlocks(promptMarkdown)}</div>
            ) : (
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                No problem description set yet.
              </div>
            )}
          </div>
        )}

        {isOwner && activeTab === 'notes' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
              Strictly private to interviewer — never sent to candidates.
            </div>

            {!evalLoaded ? (
              <div className="cs-skeleton" style={{ height: '120px', width: '100%' }} />
            ) : (
              <>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px', fontWeight: 500 }}>
                  <span>Interview Notes</span>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={7}
                    placeholder="Observations, hints given, complexity analysis, edge cases..."
                    className="cs-input"
                    style={{ resize: 'vertical', padding: '10px', fontFamily: 'inherit', fontSize: '12.5px', lineHeight: 1.5 }}
                  />
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 500 }}>Scorecard (1–5)</span>
                  {([
                    { key: 'problemSolving', label: 'Problem Solving' },
                    { key: 'codeQuality', label: 'Code Quality' },
                    { key: 'communication', label: 'Communication' }
                  ] as const).map((metric) => (
                    <div key={metric.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '12.5px' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>{metric.label}</span>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {[1, 2, 3, 4, 5].map((score) => (
                          <button
                            key={score}
                            type="button"
                            onClick={() => setRatings((prev) => ({ ...prev, [metric.key]: score }))}
                            className={ratings[metric.key] === score ? 'cs-btn-primary' : 'cs-btn-secondary'}
                            style={{ width: '26px', height: '26px', padding: 0, fontSize: '12px', justifyContent: 'center' }}
                          >
                            {score}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 500 }}>Final Recommendation</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {REC_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRecommendation(recommendation === opt.id ? '' : opt.id)}
                        className={recommendation === opt.id ? 'cs-btn-primary' : 'cs-btn-secondary'}
                        style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--success-dot)' }}>{evalSavedMsg}</span>
                  <button
                    type="button"
                    disabled={isSavingEval}
                    onClick={handleSaveEvaluation}
                    className="cs-btn-primary"
                    style={{ height: '32px', padding: '0 14px', fontSize: '12.5px' }}
                  >
                    {isSavingEval ? 'Saving...' : 'Save Notes'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {isOwner && activeTab === 'activity' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
              Real-time session, tab-switch, paste, and execution timeline (host-only).
            </div>
            {mergedActivity.length === 0 ? (
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', paddingTop: '8px' }}>
                No activity recorded yet.
              </div>
            ) : (
              mergedActivity.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border)',
                    backgroundColor: 'var(--bg)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px'
                  }}
                >
                  <div style={{ fontSize: '12.5px', color: 'var(--text)', fontWeight: 500 }}>{item.message}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{item.actorName || 'Participant'}</span>
                    <span>{new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
