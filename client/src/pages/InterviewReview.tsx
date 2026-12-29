import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import JSZip from 'jszip';
import { useAuth } from '../context/AuthContext';
import { Navbar } from '../components/Navbar';
import { Editor } from '../components/Editor';
import { useToast } from '../components/Toast';
import { ArrowLeftIcon, DownloadIcon, CheckIcon, ClockIcon, FileIcon } from '../components/Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

interface ReviewFile {
  id: string;
  name: string;
  type: 'file' | 'folder';
  language: string;
  content: string;
}

interface ReviewActivity {
  id: string;
  eventType: string;
  message: string;
  actorName?: string;
  timestamp: string;
}

const REC_OPTIONS = [
  { id: 'strong_yes', label: 'Strong Yes' },
  { id: 'yes', label: 'Yes' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'no', label: 'No' },
  { id: 'strong_no', label: 'Strong No' }
] as const;

export const InterviewReview = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, logout } = useAuth();
  const { showToast } = useToast();

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [roomName, setRoomName] = useState('Interview Review');
  const [status, setStatus] = useState<'waiting' | 'live' | 'paused' | 'ended'>('ended');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [candidateName, setCandidateName] = useState('');
  const [promptMarkdown, setPromptMarkdown] = useState('');
  const [files, setFiles] = useState<ReviewFile[]>([]);
  const [selectedFileId, setSelectedFileId] = useState('');

  const [notes, setNotes] = useState('');
  const [ratings, setRatings] = useState({ problemSolving: 0, codeQuality: 0, communication: 0 });
  const [recommendation, setRecommendation] = useState('');
  const [activityLog, setActivityLog] = useState<ReviewActivity[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    document.title = `${roomName} · Review · CoSync`;
  }, [roomName]);

  useEffect(() => {
    if (isAuthLoading || !user || !token || !roomId) {
      return;
    }

    let active = true;
    fetch(`${API_URL}/api/interviews/${roomId}/evaluation`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(async (res) => {
        if (res.status === 401) {
          logout();
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load interview review');
        }
        if (!active) return;
        setRoomName(data.room?.name || 'Interview Review');
        setStatus(data.room?.interview?.status || 'ended');
        setDurationMinutes(Number(data.room?.interview?.durationMinutes ?? 45));
        setCandidateName(data.room?.interview?.candidateName || '');
        setPromptMarkdown(data.room?.interview?.promptMarkdown || '');
        const loadedFiles: ReviewFile[] = Array.isArray(data.room?.files) ? data.room.files : [];
        setFiles(loadedFiles);
        const firstReadable = loadedFiles.find((f) => f.type !== 'folder');
        if (firstReadable) setSelectedFileId(firstReadable.id);

        setNotes(data.evaluation?.notes || '');
        setRatings(data.evaluation?.ratings || { problemSolving: 0, codeQuality: 0, communication: 0 });
        setRecommendation(data.evaluation?.recommendation || '');
        setActivityLog(Array.isArray(data.evaluation?.activityLog) ? data.evaluation.activityLog : []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load interview review');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isAuthLoading, user, token, roomId, logout]);

  const handleSave = async () => {
    if (!token || !roomId || isSaving) return;
    setIsSaving(true);
    try {
      const res = await fetch(`${API_URL}/api/interviews/${roomId}/evaluation`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ notes, ratings, recommendation })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save evaluation');
      showToast('Evaluation saved');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save evaluation', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    for (const f of files) {
      if (f.type === 'folder') zip.folder(f.name);
      else zip.file(f.name, f.content || '');
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = roomName.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'interview';
    link.href = url;
    link.download = `${safeName}-submission.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleClone = async () => {
    if (!token || !roomId) return;
    try {
      const res = await fetch(`${API_URL}/api/interviews/${roomId}/duplicate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clone interview');
      showToast('Cloned into a fresh interview room');
      navigate(`/workspace/${data.room.roomId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clone interview', 'error');
    }
  };

  const readableFiles = files.filter((f) => f.type !== 'folder');
  const activeFile = readableFiles.find((f) => f.id === selectedFileId) || readableFiles[0] || null;
  const authBlocked = !isAuthLoading && (!user || !token || !roomId);
  const displayError = authBlocked ? 'Sign in as the interviewer to view interview review details.' : error;
  const showLoading = isAuthLoading || (!authBlocked && isLoading);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      <Navbar user={user} containerMaxWidth="1200px" onLogout={logout} />

      <div style={{ maxWidth: '1200px', width: '100%', margin: '0 auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => navigate('/?tab=interviews')} className="cs-btn-secondary" style={{ height: '34px', padding: '0 12px', fontSize: '12.5px' }}>
              <ArrowLeftIcon size={14} />
              <span>Back to Interviews</span>
            </button>
            <div>
              <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>{roomName}</h1>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', display: 'flex', gap: '10px', marginTop: '2px' }}>
                <span>Status: {status}</span>
                {candidateName && <span>· Candidate: {candidateName}</span>}
                {durationMinutes > 0 && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    · <ClockIcon size={12} /> {durationMinutes}m
                  </span>
                )}
              </div>
            </div>
          </div>

          {!displayError && !showLoading && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" onClick={handleDownloadZip} className="cs-btn-secondary" style={{ height: '34px', padding: '0 12px', fontSize: '12.5px' }}>
                <DownloadIcon size={14} />
                <span>Download ZIP</span>
              </button>
              <button type="button" onClick={handleClone} className="cs-btn-secondary" style={{ height: '34px', padding: '0 12px', fontSize: '12.5px' }}>
                Clone as Template
              </button>
              <button type="button" onClick={() => navigate(`/workspace/${roomId}`)} className="cs-btn-primary" style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}>
                Open Room
              </button>
            </div>
          )}
        </div>

        {showLoading ? (
          <div className="cs-skeleton" style={{ height: '360px', width: '100%' }} />
        ) : displayError ? (
          <div className="cs-card" style={{ padding: '32px', textAlign: 'center' }}>
            <div style={{ fontSize: '15px', fontWeight: 600 }}>{displayError}</div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.55fr) minmax(300px, 1fr)', gap: '16px', alignItems: 'start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
              <div className="cs-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', height: '480px' }}>
                <div style={{ height: '38px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '4px', padding: '0 10px', overflowX: 'auto', backgroundColor: 'var(--surface)' }}>
                  {readableFiles.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedFileId(f.id)}
                      className={activeFile?.id === f.id ? 'cs-btn-secondary' : 'cs-btn-ghost'}
                      style={{ height: '26px', padding: '0 10px', fontSize: '12px', whiteSpace: 'nowrap' }}
                    >
                      <FileIcon size={12} />
                      <span>{f.name}</span>
                    </button>
                  ))}
                </div>
                <div style={{ flex: 1, overflow: 'hidden' }}>
                  {activeFile ? (
                    <Editor
                      language={activeFile.language}
                      code={activeFile.content}
                      readOnly={true}
                      onCodeChange={() => {}}
                    />
                  ) : (
                    <div style={{ padding: '24px', color: 'var(--text-secondary)', fontSize: '13px' }}>No files submitted.</div>
                  )}
                </div>
              </div>

              {promptMarkdown.trim() && (
                <div className="cs-card" style={{ padding: '16px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>Problem Prompt</div>
                  <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                    {promptMarkdown}
                  </pre>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="cs-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ fontSize: '14px', fontWeight: 600 }}>Private Interviewer Scorecard</div>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={6}
                  placeholder="Private interview feedback & strengths/weaknesses..."
                  className="cs-input"
                  style={{ resize: 'vertical', padding: '10px', fontFamily: 'inherit', fontSize: '13px', lineHeight: 1.5 }}
                />

                {([
                  { key: 'problemSolving', label: 'Problem Solving' },
                  { key: 'codeQuality', label: 'Code Quality' },
                  { key: 'communication', label: 'Communication' }
                ] as const).map((metric) => (
                  <div key={metric.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>{metric.label}</span>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      {[1, 2, 3, 4, 5].map((score) => (
                        <button
                          key={score}
                          type="button"
                          onClick={() => setRatings((prev) => ({ ...prev, [metric.key]: score }))}
                          className={ratings[metric.key] === score ? 'cs-btn-primary' : 'cs-btn-secondary'}
                          style={{ width: '28px', height: '28px', padding: 0, justifyContent: 'center', fontSize: '12px' }}
                        >
                          {score}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 500 }}>Recommendation</span>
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

                <button type="button" disabled={isSaving} onClick={handleSave} className="cs-btn-primary" style={{ height: '36px', fontSize: '13px', alignSelf: 'flex-end', padding: '0 16px' }}>
                  <CheckIcon size={14} />
                  <span>{isSaving ? 'Saving...' : 'Save Evaluation'}</span>
                </button>
              </div>

              <div className="cs-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '340px', overflowY: 'auto' }}>
                <div style={{ fontSize: '14px', fontWeight: 600 }}>Session Timeline ({activityLog.length})</div>
                {activityLog.length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>No events logged.</div>
                ) : (
                  [...activityLog].reverse().map((item) => (
                    <div key={item.id} style={{ padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: 'var(--bg)' }}>
                      <div style={{ fontSize: '12.5px', fontWeight: 500 }}>{item.message}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', marginTop: '2px' }}>
                        <span>{item.actorName || 'Participant'}</span>
                        <span>{new Date(item.timestamp).toLocaleString()}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
