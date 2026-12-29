import { useState, useRef } from 'react';
import type { FormEvent } from 'react';
import JSZip from 'jszip';
import { CloseIcon, ClockIcon, UploadIcon } from './Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

const INTERVIEW_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9-_ ]{0,39}$/;

const STARTER_OPTIONS = [
  { id: 'js-dsa', label: 'JavaScript (DSA)', defaultPrompt: '## Two Sum\n\nGiven an array of integers `nums` and an integer `target`, return indices of the two numbers such that they add up to `target`.\n\n### Constraints\n- Aim for `O(n)` time complexity.' },
  { id: 'ts-dsa', label: 'TypeScript (DSA)', defaultPrompt: '## Valid Parentheses\n\nGiven a string `s` containing `(`, `)`, `{`, `}`, `[` and `]`, determine if the input string is valid.' },
  { id: 'python-dsa', label: 'Python (DSA)', defaultPrompt: '## Longest Substring Without Repeating Characters\n\nGiven a string `s`, find the length of the longest substring without repeating characters.' },
  { id: 'cpp-dsa', label: 'C++ (DSA)', defaultPrompt: '## Maximum Subarray\n\nGiven an integer array `nums`, find the contiguous subarray with the largest sum and return its sum.' },
  { id: 'java-dsa', label: 'Java (DSA)', defaultPrompt: '## Binary Search\n\nGiven a sorted array of integers `nums` and a target `target`, return the index if found, otherwise `-1`.' },
  { id: 'react-ui', label: 'Web UI (HTML / CSS / JS)', defaultPrompt: '## Interactive Search Filter\n\nBuild a live search filter widget using HTML, CSS, and JavaScript. Use **Run / Preview** to test live DOM rendering and console output.' },
  { id: 'blank', label: 'Blank', defaultPrompt: '## Coding Challenge\n\nWrite your problem prompt here. You can update it live during the interview.' }
];

export interface CreatedInterviewSummary {
  roomId: string;
  shareCode: string;
  name: string;
}

interface CreateInterviewModalProps {
  open: boolean;
  token: string;
  onClose: () => void;
  onCreated: (room: CreatedInterviewSummary, action: 'open' | 'stay') => void;
}

export const CreateInterviewModal = ({ open, token, onClose, onCreated }: CreateInterviewModalProps) => {
  const [title, setTitle] = useState('');
  const [candidateName, setCandidateName] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [templateKind, setTemplateKind] = useState('js-dsa');
  const [promptMarkdown, setPromptMarkdown] = useState(STARTER_OPTIONS[0].defaultPrompt);
  const [promptTouched, setPromptTouched] = useState(false);
  const [requireLobby, setRequireLobby] = useState(true);
  const [allowGuestJoin, setAllowGuestJoin] = useState(true);
  const [shareVisibility, setShareVisibility] = useState<'signed-in' | 'invited'>('signed-in');
  const [invitedEmailsText, setInvitedEmailsText] = useState('');
  const [zipFiles, setZipFiles] = useState<Array<{ name: string; type: 'file' | 'folder'; content: string }>>([]);
  const [zipLabel, setZipLabel] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleTemplateSelect = (nextId: string) => {
    setTemplateKind(nextId);
    if (!promptTouched) {
      const found = STARTER_OPTIONS.find((opt) => opt.id === nextId);
      if (found) setPromptMarkdown(found.defaultPrompt);
    }
  };

  const handleZipPick = async (file: File | null) => {
    if (!file) return;
    setError('');
    try {
      const zip = await JSZip.loadAsync(file);
      const loaded: Array<{ name: string; type: 'file' | 'folder'; content: string }> = [];
      let totalSize = 0;
      const entries = Object.entries(zip.files);
      for (const [rawPath, entry] of entries) {
        const cleanPath = rawPath.replace(/^\/+|\/+$/g, '');
        if (!cleanPath || cleanPath.includes('node_modules/') || cleanPath.includes('.git/')) continue;
        if (entry.dir) {
          loaded.push({ name: cleanPath, type: 'folder', content: '' });
        } else {
          const text = await entry.async('string');
          if (text.includes('\u0000')) continue;
          totalSize += text.length;
          if (totalSize > 10 * 1024 * 1024) {
            throw new Error('Starter ZIP text contents exceed 10 MB.');
          }
          loaded.push({ name: cleanPath, type: 'file', content: text });
        }
      }
      if (loaded.length === 0) {
        throw new Error('No readable text files found in ZIP.');
      }
      setZipFiles(loaded);
      setZipLabel(`${file.name} (${loaded.filter((f) => f.type === 'file').length} files)`);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.zip$/i, '').replace(/[^a-zA-Z0-9-_ ]/g, '-').slice(0, 40));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse ZIP file.');
    }
  };

  const handleSubmit = async (e: FormEvent, launchMode: 'open' | 'stay') => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Interview title is required.');
      return;
    }
    if (!INTERVIEW_NAME_REGEX.test(cleanTitle)) {
      setError('Title can only contain letters, numbers, spaces, hyphens, and underscores (max 40 chars).');
      return;
    }

    const invitedEmails = shareVisibility === 'invited'
      ? invitedEmailsText.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@'))
      : [];
    if (shareVisibility === 'invited' && invitedEmails.length === 0) {
      setError('Enter at least one invited candidate email or switch access to Invite Link.');
      return;
    }

    setIsCreating(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/interviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: cleanTitle,
          candidateName: candidateName.trim(),
          durationMinutes,
          templateKind,
          promptMarkdown,
          requireLobby,
          allowGuestJoin,
          shareVisibility,
          invitedEmails,
          files: zipFiles.length > 0 ? zipFiles : undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create interview room');
      }
      onCreated(data.room, launchMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create interview room');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="cs-modal-backdrop" onClick={onClose} style={{ zIndex: 1200 }}>
      <div
        className="cs-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: '600px', maxHeight: '90vh', overflowY: 'auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 600 }}>New interview room</h2>
            <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
              Set up a timed coding space with lobby gate, live prompt, runner, and private notes.
            </p>
          </div>
          <button type="button" onClick={onClose} className="cs-btn-ghost" aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </div>

        <form onSubmit={(e) => handleSubmit(e, 'open')} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px', fontWeight: 500 }}>
              <span>Interview title *</span>
              <input
                type="text"
                className="cs-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Backend Round - Aarav"
                maxLength={40}
                autoFocus
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px', fontWeight: 500 }}>
              <span>Candidate name (optional)</span>
              <input
                type="text"
                className="cs-input"
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                placeholder="e.g. Aarav Mehta"
                maxLength={60}
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px', fontWeight: 500 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <ClockIcon size={13} />
                Duration timer
              </span>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[30, 45, 60, 90, 0].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setDurationMinutes(mins)}
                    className={durationMinutes === mins ? 'cs-btn-primary' : 'cs-btn-secondary'}
                    style={{ height: '32px', padding: '0 10px', fontSize: '12.5px' }}
                  >
                    {mins === 0 ? 'No timer' : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px', fontWeight: 500 }}>
              <span>Starter language / template</span>
              <select
                value={templateKind}
                onChange={(e) => handleTemplateSelect(e.target.value)}
                className="cs-input"
                style={{ cursor: 'pointer' }}
              >
                {STARTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: '8px', backgroundColor: 'var(--bg)' }}>
            <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              {zipLabel ? `Custom ZIP loaded: ${zipLabel}` : 'Optional: upload a starter ZIP instead of template files'}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {zipLabel && (
                <button
                  type="button"
                  onClick={() => { setZipFiles([]); setZipLabel(''); }}
                  className="cs-btn-ghost"
                  style={{ height: '30px', fontSize: '12px' }}
                >
                  Clear
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip"
                style={{ display: 'none' }}
                onChange={(e) => handleZipPick(e.target.files?.[0] || null)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="cs-btn-secondary"
                style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
              >
                <UploadIcon size={13} />
                <span>Upload ZIP</span>
              </button>
            </div>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px', fontWeight: 500 }}>
            <span>Problem prompt (Markdown, editable anytime during the interview)</span>
            <textarea
              className="cs-input"
              rows={5}
              value={promptMarkdown}
              onChange={(e) => { setPromptTouched(true); setPromptMarkdown(e.target.value); }}
              placeholder="Write the problem statement, examples, and constraints..."
              style={{ resize: 'vertical', minHeight: '96px', fontFamily: 'inherit', lineHeight: 1.5, padding: '10px 12px' }}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px', padding: '12px', border: '1px solid var(--border)', borderRadius: '8px', backgroundColor: 'var(--bg)' }}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', cursor: 'pointer', fontSize: '12.5px' }}>
              <input
                type="checkbox"
                checked={requireLobby}
                onChange={(e) => setRequireLobby(e.target.checked)}
                style={{ marginTop: '2px' }}
              />
              <div>
                <div style={{ fontWeight: 600, color: 'var(--text)' }}>Waiting room (Lobby)</div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '12px', marginTop: '2px' }}>
                  Candidate waits in lobby until you click Admit & Start.
                </div>
              </div>
            </label>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', cursor: 'pointer', fontSize: '12.5px' }}>
              <input
                type="checkbox"
                checked={allowGuestJoin}
                onChange={(e) => setAllowGuestJoin(e.target.checked)}
                style={{ marginTop: '2px' }}
              />
              <div>
                <div style={{ fontWeight: 600, color: 'var(--text)' }}>Allow guest join</div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '12px', marginTop: '2px' }}>
                  Candidate can join with just their name or Google/GitHub.
                </div>
              </div>
            </label>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 500 }}>Who can join</span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShareVisibility('signed-in')}
                className={shareVisibility === 'signed-in' ? 'cs-btn-primary' : 'cs-btn-secondary'}
                style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
              >
                Anyone with invite link
              </button>
              <button
                type="button"
                onClick={() => setShareVisibility('invited')}
                className={shareVisibility === 'invited' ? 'cs-btn-primary' : 'cs-btn-secondary'}
                style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
              >
                Specific emails only
              </button>
            </div>
            {shareVisibility === 'invited' && (
              <input
                type="text"
                className="cs-input"
                value={invitedEmailsText}
                onChange={(e) => setInvitedEmailsText(e.target.value)}
                placeholder="candidate@gmail.com, co-interviewer@company.com"
              />
            )}
          </div>

          {error && (
            <div style={{ color: 'var(--danger-text)', fontSize: '12.5px' }}>{error}</div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
            <button type="button" onClick={onClose} className="cs-btn-secondary" style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}>
              Cancel
            </button>
            <button
              type="button"
              disabled={isCreating}
              onClick={(e) => handleSubmit(e, 'stay')}
              className="cs-btn-secondary"
              style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
            >
              Create & Copy Link
            </button>
            <button
              type="submit"
              disabled={isCreating}
              className="cs-btn-primary"
              style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
            >
              {isCreating ? 'Creating...' : 'Create & Open Room'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
