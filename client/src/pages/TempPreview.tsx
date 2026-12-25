import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Avatar } from '../components/Avatar';
import { CustomSelect } from '../components/CustomSelect';
import {
  BrandMark,
  PlusIcon,
  SearchIcon,
  FolderIcon,
  UsersIcon,
  GithubIcon,
  CopyIcon,
  CheckIcon,
  MoreHorizontalIcon,
  FileIcon,
  CodeIcon,
  LayersIcon,
  UploadIcon,
  ArrowRightIcon,
  ArrowLeftIcon,
  LayoutGridIcon
} from '../components/Icons';

type LayoutOption = 'option1' | 'option2' | 'option3';
type SampleSize = 'one' | 'four';

interface SampleWorkspace {
  id: string;
  name: string;
  files: number;
  size: string;
  language: string | null;
  langColor: string;
  githubBranch: string | null;
  updatedAt: string;
  collaborators: Array<{ name: string }>;
}

const SAMPLE_WORKSPACES: SampleWorkspace[] = [
  {
    id: 'yetea',
    name: 'yetea',
    files: 3,
    size: '0.2 KB',
    language: 'HTML',
    langColor: '#e34c26',
    githubBranch: null,
    updatedAt: 'just now',
    collaborators: [{ name: 'Ishant Sharma' }]
  },
  {
    id: 'focustektemp',
    name: 'focustektemp',
    files: 43,
    size: '499.9 KB',
    language: 'JSX',
    langColor: '#f1e05a',
    githubBranch: 'main',
    updatedAt: '4h ago',
    collaborators: [{ name: 'Ishant Sharma' }, { name: 'Riya Patel' }]
  },
  {
    id: 'jhp-enterprise',
    name: 'jhp-enterprise',
    files: 16,
    size: '134.5 KB',
    language: 'JS',
    langColor: '#f1e05a',
    githubBranch: 'main',
    updatedAt: '2d ago',
    collaborators: [{ name: 'Ishant Sharma' }]
  },
  {
    id: 'api-notes',
    name: 'api-notes',
    files: 4,
    size: '8.8 KB',
    language: null,
    langColor: '#71717a',
    githubBranch: null,
    updatedAt: '3d ago',
    collaborators: [{ name: 'Ishant Sharma' }, { name: 'Aarav Mehta' }, { name: 'Neha Rao' }]
  }
];

const QUICK_STARTS = [
  { id: 'blank', title: 'Blank workspace', desc: 'Empty workspace', icon: <FileIcon size={16} color="var(--text-secondary)" /> },
  { id: 'react', title: 'React + Vite', desc: 'React app with Vite', icon: <CodeIcon size={16} color="var(--text-secondary)" /> },
  { id: 'web', title: 'HTML, CSS & JS', desc: 'HTML, CSS and JavaScript', icon: <LayersIcon size={16} color="var(--text-secondary)" /> },
  { id: 'github', title: 'Import from GitHub', desc: 'Clone a repository', icon: <GithubIcon size={16} color="var(--text-secondary)" /> },
  { id: 'zip', title: 'Upload ZIP', desc: 'Import local project archive', icon: <UploadIcon size={16} color="var(--text-secondary)" /> }
];

export const TempPreview = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [option, setOption] = useState<LayoutOption>('option1');
  const [sampleSize, setSampleSize] = useState<SampleSize>('one');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sortBy, setSortBy] = useState('updated');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [referralCopied, setReferralCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const items = (sampleSize === 'one' ? SAMPLE_WORKSPACES.slice(0, 1) : SAMPLE_WORKSPACES).filter((ws) => {
    if (sourceFilter === 'github' && !ws.githubBranch) return false;
    if (sourceFilter === 'local' && ws.githubBranch) return false;
    if (searchQuery.trim() && !ws.name.toLowerCase().includes(searchQuery.trim().toLowerCase())) return false;
    return true;
  });

  const handleCopy = (id: string) => {
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const renderToolbar = (showViewHint?: boolean) => (
    <div style={{
      display: 'flex',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: '12px',
      borderBottom: '1px solid var(--border)',
      paddingBottom: '8px'
    }}>
      <nav style={{ display: 'flex', alignItems: 'center', gap: '22px' }}>
        <button
          type="button"
          style={{
            height: '45px',
            padding: '0 2px 9px',
            background: 'transparent',
            border: 'none',
            borderBottom: '2px solid var(--accent)',
            marginBottom: '-9px',
            color: 'var(--text)',
            fontSize: '13.5px',
            fontWeight: 500,
            cursor: 'pointer',
            fontFamily: 'inherit',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px'
          }}
        >
          <FolderIcon size={15} />
          <span>Workspaces</span>
        </button>
        <button
          type="button"
          style={{
            height: '45px',
            padding: '0 2px 9px',
            background: 'transparent',
            border: 'none',
            borderBottom: '2px solid transparent',
            marginBottom: '-9px',
            color: 'var(--text-secondary)',
            fontSize: '13.5px',
            fontWeight: 400,
            cursor: 'pointer',
            fontFamily: 'inherit',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px'
          }}
        >
          <UsersIcon size={15} />
          <span>Shared with me</span>
        </button>
      </nav>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        {showViewHint && (
          <span className="cs-pill" style={{ height: '28px', gap: '5px', fontSize: '12px' }}>
            <LayoutGridIcon size={13} />
            <span>Grid</span>
          </span>
        )}
        <CustomSelect
          ariaLabel="Filter workspaces"
          value={sourceFilter}
          onChange={setSourceFilter}
          menuAlign="right"
          style={{ height: '36px', fontSize: '13px', width: '132px' }}
          options={[
            { value: 'all', label: `All (${sampleSize === 'one' ? 1 : 4})` },
            { value: 'github', label: `GitHub (${sampleSize === 'one' ? 0 : 2})` },
            { value: 'local', label: `Local (${sampleSize === 'one' ? 1 : 2})` }
          ]}
        />
        <CustomSelect
          ariaLabel="Sort workspaces"
          value={sortBy}
          onChange={setSortBy}
          menuAlign="right"
          style={{ height: '36px', fontSize: '13px', width: '124px' }}
          options={[
            { value: 'updated', label: 'Recent' },
            { value: 'name', label: 'Name (A–Z)' }
          ]}
        />
        <button type="button" className="cs-btn-secondary" style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}>
          Join
        </button>
        <button type="button" className="cs-btn-primary" style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}>
          <PlusIcon size={15} />
          <span>New workspace</span>
        </button>
      </div>
    </div>
  );

  const renderTable = () => (
    <div className="cs-card" style={{ display: 'flex', flexDirection: 'column', overflow: 'visible' }}>
      <div
        className="cs-ws-grid"
        style={{
          height: '38px',
          padding: '0 16px',
          borderBottom: '1px solid var(--border)',
          fontSize: '11.5px',
          fontWeight: 600,
          letterSpacing: '0.04em',
          color: 'var(--text-secondary)'
        }}
      >
        <span>NAME</span>
        <span className="cs-ws-col-hide-mobile">LANGUAGE</span>
        <span className="cs-ws-col-hide-mobile">SOURCE</span>
        <span>UPDATED</span>
        <span />
      </div>
      {items.map((ws, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <div
            key={ws.id}
            className="cs-ws-grid cs-list-row"
            style={{
              height: '64px',
              padding: '0 16px',
              cursor: 'pointer',
              borderBottom: isLast ? 'none' : '1px solid var(--border)',
              borderRadius: isLast ? '0 0 8px 8px' : 0
            }}
          >
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span className="cs-ws-name-link" style={{ fontSize: '14px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {ws.name}
              </span>
              <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                {ws.files} {ws.files === 1 ? 'file' : 'files'} · {ws.size}
              </span>
            </div>

            <div className="cs-ws-col-hide-mobile" style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '13px', color: 'var(--text-secondary)' }}>
              {ws.language ? (
                <>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: ws.langColor, flexShrink: 0 }} />
                  <span style={{ color: 'var(--text)' }}>{ws.language}</span>
                </>
              ) : (
                <span style={{ color: 'var(--text-disabled)' }}>—</span>
              )}
            </div>

            <div className="cs-ws-col-hide-mobile" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              {ws.githubBranch ? (
                <>
                  <GithubIcon size={13} color="var(--text-secondary)" />
                  <span style={{ color: 'var(--text)', fontFamily: 'monospace' }}>{ws.githubBranch}</span>
                </>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>Not linked</span>
              )}
            </div>

            <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', fontWeight: 500, whiteSpace: 'nowrap' }}>
              {ws.updatedAt}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
              <button
                type="button"
                onClick={() => handleCopy(ws.id)}
                title="Copy invite link"
                className="cs-btn-ghost cs-row-hover-reveal"
                style={{ width: '28px', height: '28px', padding: 0 }}
              >
                {copiedId === ws.id ? <CheckIcon size={14} color="var(--success-dot)" /> : <CopyIcon size={14} />}
              </button>
              <button type="button" title="Workspace actions" className="cs-btn-ghost" style={{ width: '28px', height: '28px', padding: 0 }}>
                <MoreHorizontalIcon size={16} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderQuickStartStrip = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' }}>Quick start</span>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Launch from a template or repository</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '10px' }}>
        {QUICK_STARTS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="cs-card"
            style={{
              padding: '14px 16px',
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '12px',
              transition: 'border-color 0.14s ease, background-color 0.14s ease'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = 'var(--border-strong)';
              e.currentTarget.style.backgroundColor = 'var(--surface-hover)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.backgroundColor = 'var(--surface)';
            }}
          >
            <div style={{
              width: '30px',
              height: '30px',
              borderRadius: '6px',
              border: '1px solid var(--border)',
              backgroundColor: 'var(--bg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              {item.icon}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '13.5px', fontWeight: 500, color: 'var(--text)' }}>{item.title}</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>{item.desc}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );

  const renderPlaygroundBanner = () => (
    <div
      className="cs-card"
      style={{
        padding: '16px 20px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '14px'
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>Interactive playground</span>
          <span className="cs-pill" style={{ fontSize: '11px', height: '20px', padding: '0 8px' }}>
            <span className="cs-status-dot" style={{ backgroundColor: 'var(--accent)' }} />
            <span>Try voice + sync</span>
          </span>
        </div>
        <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
          Open a ready-to-edit sample project to test real-time cursors and built-in voice rooms.
        </span>
      </div>
      <button type="button" className="cs-btn-secondary" style={{ height: '34px', padding: '0 13px', fontSize: '12.5px' }}>
        <span>Open playground</span>
        <ArrowRightIcon size={14} />
      </button>
    </div>
  );

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg)', color: 'var(--text)', display: 'flex', flexDirection: 'column' }}>
      <header style={{
        height: '56px',
        minHeight: '56px',
        backgroundColor: 'var(--chrome)',
        borderBottom: '1px solid var(--border)',
        width: '100%'
      }}>
        <div style={{
          maxWidth: '1120px',
          height: '100%',
          margin: '0 auto',
          padding: '0 24px',
          display: 'grid',
          gridTemplateColumns: '1fr minmax(220px, 340px) 1fr',
          alignItems: 'center',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={() => navigate('/')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '9px',
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                color: 'var(--text)',
                fontFamily: 'inherit'
              }}
            >
              <BrandMark size={28} />
              <span style={{ fontSize: '15px', fontWeight: 600, letterSpacing: '-0.02em' }}>CoSync</span>
            </button>
          </div>

          <div style={{ position: 'relative', width: '100%' }}>
            <span style={{
              position: 'absolute',
              left: '11px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
              display: 'inline-flex',
              pointerEvents: 'none'
            }}>
              <SearchIcon size={14} />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search workspaces..."
              className="cs-input"
              style={{ width: '100%', height: '36px', padding: '0 54px 0 32px', fontSize: '13px' }}
            />
            <span className="cs-kbd" style={{
              position: 'absolute',
              right: '8px',
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none'
            }}>
              Ctrl K
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="cs-btn-secondary"
              style={{ height: '32px', padding: '0 10px', fontSize: '12px' }}
            >
              <ArrowLeftIcon size={13} />
              <span>Live dashboard</span>
            </button>
            <Avatar name={user?.name || 'Ishant Sharma'} picture={user?.picture} size={28} />
          </div>
        </div>
      </header>

      <div style={{
        backgroundColor: 'var(--surface)',
        borderBottom: '1px solid var(--border)'
      }}>
        <div style={{
          maxWidth: '1120px',
          margin: '0 auto',
          padding: '10px 24px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>Layout preview:</span>
            <div style={{
              display: 'inline-flex',
              backgroundColor: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: '6px',
              padding: '3px',
              gap: '2px',
              flexWrap: 'wrap'
            }}>
              {[
                { id: 'option1' as const, label: 'Option 1 · Table + Quick Start' },
                { id: 'option2' as const, label: 'Option 2 · Workspace Cards' },
                { id: 'option3' as const, label: 'Option 3 · Two-Column + Status Rail' }
              ].map((item) => {
                const active = option === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setOption(item.id)}
                    style={{
                      height: '30px',
                      padding: '0 12px',
                      borderRadius: '4px',
                      border: 'none',
                      backgroundColor: active ? 'var(--surface-hover)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-secondary)',
                      fontSize: '12.5px',
                      fontWeight: active ? 500 : 400,
                      cursor: 'pointer',
                      fontFamily: 'inherit'
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{
            display: 'inline-flex',
            backgroundColor: 'var(--bg)',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            padding: '3px',
            gap: '2px'
          }}>
            {[
              { id: 'one' as const, label: '1 workspace' },
              { id: 'four' as const, label: '4 workspaces' }
            ].map((item) => {
              const active = sampleSize === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSampleSize(item.id)}
                  style={{
                    height: '28px',
                    padding: '0 10px',
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: active ? 'var(--surface-hover)' : 'transparent',
                    color: active ? 'var(--text)' : 'var(--text-secondary)',
                    fontSize: '12px',
                    fontWeight: active ? 500 : 400,
                    cursor: 'pointer',
                    fontFamily: 'inherit'
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main style={{ flex: 1 }}>
        <div style={{
          maxWidth: '1120px',
          padding: '24px 24px 48px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px'
        }}>
          {option === 'option1' && (
            <>
              {renderToolbar(false)}
              {renderTable()}
              {renderQuickStartStrip()}
              {sampleSize === 'one' && renderPlaygroundBanner()}
            </>
          )}

          {option === 'option2' && (
            <>
              {renderToolbar(true)}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
                gap: '12px'
              }}>
                {items.map((ws) => (
                  <div
                    key={ws.id}
                    className="cs-card cs-list-row"
                    style={{
                      padding: '16px 18px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '18px',
                      minHeight: '132px',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="cs-ws-name-link" style={{ fontSize: '14.5px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ws.name}
                        </div>
                        <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '3px', fontVariantNumeric: 'tabular-nums' }}>
                          {ws.files} {ws.files === 1 ? 'file' : 'files'} · {ws.size}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => handleCopy(ws.id)}
                          title="Copy invite link"
                          className="cs-btn-ghost cs-row-hover-reveal"
                          style={{ width: '28px', height: '28px', padding: 0 }}
                        >
                          {copiedId === ws.id ? <CheckIcon size={14} color="var(--success-dot)" /> : <CopyIcon size={14} />}
                        </button>
                        <button type="button" title="Workspace actions" className="cs-btn-ghost" style={{ width: '28px', height: '28px', padding: 0 }}>
                          <MoreHorizontalIcon size={16} />
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                        {ws.language ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--text)' }}>
                            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: ws.langColor }} />
                            <span>{ws.language}</span>
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-disabled)' }}>—</span>
                        )}
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          {ws.githubBranch ? (
                            <>
                              <GithubIcon size={13} color="var(--text-secondary)" />
                              <span style={{ fontFamily: 'monospace', color: 'var(--text)' }}>{ws.githubBranch}</span>
                            </>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>Not linked</span>
                          )}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center' }}>
                          {ws.collaborators.slice(0, 3).map((c, idx) => (
                            <div key={c.name} style={{ marginLeft: idx === 0 ? 0 : '-6px' }}>
                              <Avatar name={c.name} size={20} />
                            </div>
                          ))}
                        </div>
                        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{ws.updatedAt}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {renderQuickStartStrip()}
            </>
          )}

          {option === 'option3' && (
            <>
              {renderToolbar(false)}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) 300px',
                gap: '20px',
                alignItems: 'start'
              }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
                  {renderTable()}
                  {renderQuickStartStrip()}
                </div>

                <aside style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="cs-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>Plan & storage</span>
                      <span className="cs-pill" style={{ height: '22px', fontSize: '11.5px', padding: '0 8px' }}>
                        <span className="cs-status-dot" style={{ backgroundColor: 'var(--accent)' }} />
                        <span>Plus</span>
                      </span>
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                      {sampleSize === 'one' ? '0.2 KB of 50 MB used' : '643.4 KB of 50 MB used'}
                    </div>
                    <div style={{ height: '4px', width: '100%', borderRadius: '999px', backgroundColor: 'var(--surface-hover)', overflow: 'hidden' }}>
                      <div style={{
                        height: '100%',
                        width: sampleSize === 'one' ? '4px' : '8px',
                        borderRadius: '999px',
                        backgroundColor: 'var(--accent)'
                      }} />
                    </div>
                    <button type="button" className="cs-btn-secondary" style={{ height: '32px', fontSize: '12.5px', marginTop: '2px' }}>
                      Compare plans
                    </button>
                  </div>

                  <div className="cs-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>GitHub sync</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success-dot)' }} />
                        <span>Connected</span>
                      </span>
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                      Signed in as <span style={{ color: 'var(--text)', fontFamily: 'monospace' }}>@ishhant</span>. Ready for one-click imports and commits.
                    </div>
                  </div>

                  <div className="cs-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>Invite teammates</span>
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      Share CoSync with friends to collaborate in live rooms with built-in voice chat.
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setReferralCopied(true);
                        setTimeout(() => setReferralCopied(false), 1600);
                      }}
                      className="cs-btn-secondary"
                      style={{ height: '32px', fontSize: '12.5px' }}
                    >
                      {referralCopied ? <CheckIcon size={14} color="var(--success-dot)" /> : <CopyIcon size={14} />}
                      <span>{referralCopied ? 'Invite link copied' : 'Copy invite link'}</span>
                    </button>
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
