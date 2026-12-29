import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  GitBranch,
  Globe,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  X,
} from './ThemedIcons';
import { useI18n } from '../i18n';
import { FileTypeIcon } from './FileTypeIcon';
import { StyleIcon } from './StyleIcon';
import {
  ALL_PROJECT_FILE_TYPE_IDS,
  PROJECT_FILE_TYPES,
  PROJECT_TYPE_PRESETS,
  countTreeFilesByProjectType,
  mapDefaultFileTypeToProjectFileType,
  normalizeAllowedFileTypes,
  normalizeDefaultFileType,
  normalizeProjectGitHubSync,
  type FilterableTreeNode,
  type ProjectDefaultFileTypeId,
  type ProjectFileTypeId,
  type ProjectGitHubSyncConfig,
} from '../utils/projectFilter';
import { CREATABLE_FILE_TYPES } from '../utils/newFileTemplates';
import { isTauriNativeClient, openExternalUrlNative } from '../utils/localFileBridge';
import {
  parseGitHubRepoInput,
  redactSecretFromText,
  suggestGitHubRepoName,
  verifyGitHubToken,
  type GitHubInitCreateRequest,
  type GitHubProjectSyncRequest,
  type GitHubSyncActionResult,
} from '../utils/githubSync';
import {
  queryWorkspaceGitStatus,
  type GitRepoStatusResult,
} from '../utils/syncBridge';

export interface ProjectSettingsTargetFolder {
  id: string;
  folderName: string;
  rootPath?: string;
  entries: FilterableTreeNode[];
  allowedFileTypes?: ProjectFileTypeId[];
  defaultFileType?: ProjectDefaultFileTypeId;
  githubSync?: ProjectGitHubSyncConfig;
}

export interface ProjectSettingsUpdatePayload {
  allowedFileTypes: ProjectFileTypeId[] | undefined;
  defaultFileType: ProjectDefaultFileTypeId | undefined;
  githubSync?: ProjectGitHubSyncConfig;
}

export type ProjectSettingsTabId = 'files' | 'sync';

interface ProjectSettingsModalProps {
  folder: ProjectSettingsTargetFolder | null;
  initialTab?: ProjectSettingsTabId;
  githubToken?: string;
  onGithubTokenChange?: (token: string) => void;
  onClose: () => void;
  onSaveProjectSettings: (
    folderId: string,
    payload: ProjectSettingsUpdatePayload
  ) => void;
  onSyncProjectWithGitHub?: (
    req: GitHubProjectSyncRequest
  ) => Promise<GitHubSyncActionResult>;
  onInitAndCreateGitHubRepo?: (
    req: GitHubInitCreateRequest
  ) => Promise<GitHubSyncActionResult>;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  folder,
  initialTab = 'files',
  githubToken = '',
  onGithubTokenChange,
  onClose,
  onSaveProjectSettings,
  onSyncProjectWithGitHub,
  onInitAndCreateGitHubRepo,
}) => {
  const { isEn, tr } = useI18n();
  const isNativeDesktop = useMemo(() => isTauriNativeClient(), []);
  const [activeTab, setActiveTab] = useState<ProjectSettingsTabId>(initialTab);

  // Tab 1: Visible file types & default new-file format
  const [selectedSet, setSelectedSet] = useState<Set<ProjectFileTypeId>>(() => {
    const init = folder?.allowedFileTypes?.length
      ? folder.allowedFileTypes
      : ALL_PROJECT_FILE_TYPE_IDS;
    return new Set<ProjectFileTypeId>(init);
  });
  const [defaultFileType, setDefaultFileType] = useState<
    ProjectDefaultFileTypeId | undefined
  >(() => normalizeDefaultFileType(folder?.defaultFileType));

  // Tab 2: Per-project GitHub / Local Git sync
  const [repoInput, setRepoInput] = useState('');
  const [branchInput, setBranchInput] = useState('main');
  const [commitMessage, setCommitMessage] = useState('');
  const [useLocalGit, setUseLocalGit] = useState(true);
  const [gitStatus, setGitStatus] = useState<GitRepoStatusResult | null>(null);
  const [gitStatusLoading, setGitStatusLoading] = useState(false);

  // Setup / edit remote & progressive disclosure
  const [setupMode, setSetupMode] = useState<'link' | 'create'>('link');
  const [editingRemote, setEditingRemote] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);

  // Token verification & async feedback
  const [verifyingToken, setVerifyingToken] = useState(false);
  const [verifiedLogin, setVerifiedLogin] = useState<string | null>(null);
  const [syncBusyAction, setSyncBusyAction] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
    backupPath?: string;
    conflictFiles?: string[];
  } | null>(null);

  const activeFolderId = folder?.id ?? null;

  useEffect(() => {
    if (!folder) return;
    setActiveTab(initialTab);
    const init = folder.allowedFileTypes?.length
      ? folder.allowedFileTypes
      : ALL_PROJECT_FILE_TYPE_IDS;
    setSelectedSet(new Set<ProjectFileTypeId>(init));
    setDefaultFileType(normalizeDefaultFileType(folder.defaultFileType));
    setRepoInput(folder.githubSync?.repo || '');
    setBranchInput(folder.githubSync?.branch || 'main');
    setCommitMessage('');
    setUseLocalGit(
      isNativeDesktop && Boolean(folder.rootPath)
        ? folder.githubSync?.mode !== 'github-api'
        : false
    );
    setNewRepoName(suggestGitHubRepoName(folder.folderName));
    setNewRepoDesc('');
    setNewRepoPrivate(true);
    setSetupMode('link');
    setEditingRemote(false);
    setShowAdvanced(false);
    setSyncNotice(null);
    setVerifiedLogin(null);
    // Only reset modal form state when opening a different folder or switching modal launch tab,
    // not when an in-modal sync updates folder.githubSync metadata.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolderId, initialTab, isNativeDesktop]);

  useEffect(() => {
    if (!folder || activeTab !== 'sync' || !isNativeDesktop || !folder.rootPath) {
      return;
    }
    let cancelled = false;
    setGitStatusLoading(true);
    void queryWorkspaceGitStatus(folder.rootPath)
      .then((status) => {
        if (cancelled) return;
        setGitStatus(status);
        if (status?.isRepo && status.branch && !folder.githubSync?.branch) {
          setBranchInput(status.branch);
        }
        if (status?.remoteUrl && !repoInput.trim()) {
          const parsed = parseGitHubRepoInput(status.remoteUrl);
          setRepoInput(parsed ? parsed.fullName : status.remoteUrl);
        }
      })
      .finally(() => {
        if (!cancelled) setGitStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder?.id, folder?.rootPath, activeTab, isNativeDesktop]);

  useEffect(() => {
    if (!folder) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [folder, onClose]);

  const typeCounts = useMemo(
    () =>
      folder
        ? countTreeFilesByProjectType(folder.entries)
        : { total: 0, byType: {} as Record<ProjectFileTypeId, number> },
    [folder]
  );

  const visibleFileCount = useMemo(() => {
    let sum = 0;
    for (const id of selectedSet) {
      sum += typeCounts.byType[id] || 0;
    }
    return sum;
  }, [selectedSet, typeCounts]);

  if (!folder) return null;

  const isAllSelected = selectedSet.size === ALL_PROJECT_FILE_TYPE_IDS.length;
  const isEmptySelection = selectedSet.size === 0;
  const canUseLocalGit = isNativeDesktop && Boolean(folder.rootPath);
  const rawLinkedRemote = (folder.githubSync?.repo || gitStatus?.remoteUrl || '').trim();
  const parsedLinkedRemote = rawLinkedRemote ? parseGitHubRepoInput(rawLinkedRemote) : null;
  const detectedRemoteDisplay = parsedLinkedRemote ? parsedLinkedRemote.fullName : rawLinkedRemote;
  const remoteWebUrl = (() => {
    if (parsedLinkedRemote) return parsedLinkedRemote.htmlUrl;
    if (!rawLinkedRemote) return null;
    const sshMatch = rawLinkedRemote.match(/^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?$/i);
    if (sshMatch) return `https://${sshMatch[1]}/${sshMatch[2]}`;
    if (/^https?:\/\//i.test(rawLinkedRemote)) {
      return rawLinkedRemote
        .replace(/^(https?:\/\/)[^/@]+@/i, '$1')
        .replace(/\.git$/i, '');
    }
    return null;
  })();
  const isLinkedRemote = Boolean(detectedRemoteDisplay);
  const showSetupCard = !isLinkedRemote || editingRemote;

  const toggleType = (typeId: ProjectFileTypeId) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(typeId)) {
        next.delete(typeId);
        if (
          defaultFileType &&
          mapDefaultFileTypeToProjectFileType(defaultFileType) === typeId
        ) {
          setDefaultFileType(undefined);
        }
      } else {
        next.add(typeId);
      }
      return next;
    });
  };

  const handleSelectDefaultFileType = (
    nextType: ProjectDefaultFileTypeId | undefined
  ) => {
    setDefaultFileType(nextType);
    if (nextType) {
      const mappedProjectType = mapDefaultFileTypeToProjectFileType(nextType);
      setSelectedSet((prev) => {
        if (prev.has(mappedProjectType)) return prev;
        const next = new Set(prev);
        next.add(mappedProjectType);
        return next;
      });
    }
  };

  const matchesPreset = (presetTypes: readonly ProjectFileTypeId[]): boolean => {
    if (selectedSet.size !== presetTypes.length) return false;
    return presetTypes.every((t) => selectedSet.has(t));
  };

  const buildNextGitHubSync = (): ProjectGitHubSyncConfig | undefined => {
    const trimmedRepo = repoInput.trim();
    if (!trimmedRepo) return undefined;
    const parsed = parseGitHubRepoInput(trimmedRepo);
    const normalizedRepo = parsed ? parsed.fullName : trimmedRepo;
    return normalizeProjectGitHubSync({
      repo: normalizedRepo,
      branch: branchInput.trim() || 'main',
      mode: canUseLocalGit && useLocalGit ? 'local-git' : 'github-api',
      lastSyncedAt: folder.githubSync?.lastSyncedAt,
    });
  };

  const handleSave = () => {
    if (isEmptySelection) return;
    const normalizedAllowed = normalizeAllowedFileTypes(Array.from(selectedSet));
    const normalizedDefault = normalizeDefaultFileType(defaultFileType);
    const nextSync = buildNextGitHubSync();
    onSaveProjectSettings(folder.id, {
      allowedFileTypes: normalizedAllowed,
      defaultFileType: normalizedDefault,
      githubSync: nextSync,
    });
    onClose();
  };

  const handleVerifyToken = async () => {
    const clean = githubToken.trim();
    if (!clean) {
      setSyncNotice({
        kind: 'error',
        text: tr('请先输入 GitHub Token', 'Enter a GitHub token first.'),
      });
      return;
    }
    setVerifyingToken(true);
    setSyncNotice(null);
    try {
      const user = await verifyGitHubToken(clean);
      setVerifiedLogin(user.login);
      setSyncNotice({
        kind: 'success',
        text: tr(
          `Token 验证通过：@${user.login}${user.name ? ` (${user.name})` : ''}（仅保存在当前会话内存）`,
          `Verified as @${user.login} (kept in memory for this session only)`
        ),
      });
    } catch (err) {
      setVerifiedLogin(null);
      setSyncNotice({
        kind: 'error',
        text: redactSecretFromText(
          err instanceof Error ? err.message : String(err),
          clean
        ),
      });
    } finally {
      setVerifyingToken(false);
    }
  };

  const refreshLocalGitStatus = async () => {
    if (!canUseLocalGit || !folder.rootPath) return;
    setGitStatusLoading(true);
    try {
      const status = await queryWorkspaceGitStatus(folder.rootPath);
      setGitStatus(status);
    } finally {
      setGitStatusLoading(false);
    }
  };

  const handleRunProjectSync = async (
    action: 'pull' | 'push' | 'init-local-git'
  ) => {
    if (!onSyncProjectWithGitHub) return;
    setSyncBusyAction(action);
    setSyncNotice(null);
    try {
      const res = await onSyncProjectWithGitHub({
        folderId: folder.id,
        action,
        repoInput: repoInput.trim() || undefined,
        branch: branchInput.trim() || 'main',
        commitMessage: commitMessage.trim() || undefined,
        token: githubToken.trim() || undefined,
        useLocalGit: canUseLocalGit && useLocalGit,
      });
      if (res.repo) setRepoInput(res.repo);
      if (res.branch) setBranchInput(res.branch);
      if (res.ok) {
        setEditingRemote(false);
      }
      setSyncNotice({
        kind: res.ok ? 'success' : 'error',
        text: res.message,
        backupPath: res.backupPath,
        conflictFiles: res.conflictFiles,
      });
      if (canUseLocalGit) {
        void refreshLocalGitStatus();
      }
    } catch (err) {
      setSyncNotice({
        kind: 'error',
        text: redactSecretFromText(
          err instanceof Error ? err.message : String(err),
          githubToken
        ),
      });
    } finally {
      setSyncBusyAction(null);
    }
  };

  const handleCreateAndInit = async () => {
    if (!onInitAndCreateGitHubRepo) return;
    const cleanToken = githubToken.trim();
    if (!cleanToken) {
      setSyncNotice({
        kind: 'error',
        text: tr(
          '创建 GitHub 仓库需要填写 GitHub Personal Access Token（具备 repo 权限）',
          'A GitHub Personal Access Token with repo scope is required to create a repository.'
        ),
      });
      return;
    }
    setSyncBusyAction('create-repo');
    setSyncNotice(null);
    try {
      const res = await onInitAndCreateGitHubRepo({
        folderId: folder.id,
        repoName: newRepoName.trim() || suggestGitHubRepoName(folder.folderName),
        description: newRepoDesc.trim() || undefined,
        isPrivate: newRepoPrivate,
        branch: branchInput.trim() || 'main',
        token: cleanToken,
        useLocalGit: canUseLocalGit && useLocalGit,
      });
      if (res.repo) setRepoInput(res.repo);
      if (res.branch) setBranchInput(res.branch);
      if (res.ok) {
        setEditingRemote(false);
        setSetupMode('link');
      }
      setSyncNotice({
        kind: res.ok ? 'success' : 'error',
        text: res.message,
        backupPath: res.backupPath,
        conflictFiles: res.conflictFiles,
      });
      if (canUseLocalGit) {
        void refreshLocalGitStatus();
      }
    } catch (err) {
      setSyncNotice({
        kind: 'error',
        text: redactSecretFromText(
          err instanceof Error ? err.message : String(err),
          cleanToken
        ),
      });
    } finally {
      setSyncBusyAction(null);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-settings-modal-title"
        data-testid="project-settings-modal"
        className="w-full max-w-2xl rounded-2xl border border-hairline bg-surface text-ink shadow-xl flex flex-col max-h-[88vh] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-hairline shrink-0">
          <div className="min-w-0 flex items-start gap-2.5">
            <div className="mt-0.5 p-1.5 rounded-lg bg-subtle shrink-0">
              <StyleIcon name="settings" active className="w-4 h-4 shrink-0" />
            </div>
            <div className="min-w-0">
              <h2
                id="project-settings-modal-title"
                className="text-sm font-semibold text-ink truncate"
              >
                {tr(`项目设置 · ${folder.folderName}`, `Project Settings · ${folder.folderName}`)}
              </h2>
              <p
                title={folder.rootPath || folder.folderName}
                className="text-xs text-ink-muted truncate mt-0.5"
              >
                {folder.rootPath || folder.folderName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr('关闭项目设置', 'Close project settings')}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Tabs */}
        <div
          role="tablist"
          aria-label={tr('项目设置分类', 'Project settings sections')}
          className="flex items-center gap-1 px-5 py-2 border-b border-hairline bg-subtle/25 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'files'}
            data-testid="project-settings-tab-files"
            onClick={() => setActiveTab('files')}
            className={`px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'files'
                ? 'bg-accent text-accent-fg font-medium'
                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
            }`}
          >
            {tr('默认格式与文件筛选', 'Default Format & Filter')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sync'}
            data-testid="project-settings-tab-sync"
            onClick={() => setActiveTab('sync')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'sync'
                ? 'bg-accent text-accent-fg font-medium'
                : 'text-ink-secondary hover:text-ink hover:bg-subtle'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tr('GitHub · Git 云同步', 'GitHub & Git Sync')}</span>
            {folder.githubSync?.repo && (
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded ${
                  activeTab === 'sync'
                    ? 'bg-black/15 text-accent-fg'
                    : 'bg-accent/12 text-accent'
                }`}
              >
                {tr('已关联', 'Linked')}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
          {activeTab === 'files' ? (
            <>
              {/* Section 1: Per-Project Default New File Format */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-ink">
                      {tr('默认新建文件格式', 'Default New File Format')}
                    </div>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      {tr(
                        '在该项目中点击「+」或按 Ctrl+N 新建文件时，自动预选此处配置的格式。',
                        'Preselected automatically when creating new files inside this project.'
                      )}
                    </p>
                  </div>
                  <span className="text-[11px] text-accent font-medium tabular-nums">
                    {defaultFileType
                      ? `.${defaultFileType}`
                      : tr('自动跟随', 'Auto')}
                  </span>
                </div>

                <div
                  role="radiogroup"
                  aria-label={tr('默认新建文件格式', 'Default new file format')}
                  className="grid grid-cols-2 sm:grid-cols-3 gap-1.5"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!defaultFileType}
                    data-testid="project-default-format-auto"
                    onClick={() => handleSelectDefaultFileType(undefined)}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors duration-100 cursor-pointer ${
                      !defaultFileType
                        ? 'border-accent bg-accent/10 text-ink ring-1 ring-accent/25'
                        : 'border-hairline bg-subtle/30 text-ink-secondary hover:bg-subtle/70 hover:text-ink'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        {tr('自动跟随', 'Auto')}
                      </div>
                      <div className="text-[10px] text-ink-muted truncate">
                        {tr('优先 .md 或已选首项', 'Prefers .md or first allowed')}
                      </div>
                    </div>
                    {!defaultFileType && (
                      <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                    )}
                  </button>

                  {CREATABLE_FILE_TYPES.map((opt) => {
                    const active = defaultFileType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`project-default-format-${opt.id}`}
                        onClick={() => handleSelectDefaultFileType(opt.id)}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors duration-100 cursor-pointer ${
                          active
                            ? 'border-accent bg-accent/10 text-ink ring-1 ring-accent/25'
                            : 'border-hairline bg-subtle/30 text-ink-secondary hover:bg-subtle/70 hover:text-ink'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileTypeIcon
                            fileName={`sample${opt.ext}`}
                            className="w-4 h-4 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">
                              {opt.label}
                            </div>
                            <div className="text-[10px] text-ink-muted font-mono truncate">
                              {opt.ext}
                            </div>
                          </div>
                        </div>
                        {active && (
                          <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              <div className="h-px bg-hairline" aria-hidden="true" />

              {/* Section 2: Visible File Types */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-xs font-medium text-ink">
                    {tr('只展示的文件类型', 'Visible File Types')}
                  </div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    <span>
                      {tr(
                        `已选 ${selectedSet.size} / ${ALL_PROJECT_FILE_TYPE_IDS.length} 类`,
                        `${selectedSet.size} / ${ALL_PROJECT_FILE_TYPE_IDS.length} types`
                      )}
                    </span>
                    <span aria-hidden="true" className="mx-1.5">
                      ·
                    </span>
                    <span>
                      {tr(
                        `展示 ${visibleFileCount} / ${typeCounts.total} 个文件`,
                        `${visibleFileCount} / ${typeCounts.total} files shown`
                      )}
                    </span>
                  </div>
                </div>

                {/* Presets Bar */}
                <div
                  role="group"
                  aria-label={tr('文件类型快捷预设', 'File type presets')}
                  className="flex items-center justify-between gap-1.5 flex-wrap"
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {PROJECT_TYPE_PRESETS.map((preset) => {
                      const active = matchesPreset(preset.types);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            const nextSet = new Set<ProjectFileTypeId>(preset.types);
                            if (defaultFileType) {
                              const mapped = mapDefaultFileTypeToProjectFileType(defaultFileType);
                              if (!nextSet.has(mapped)) {
                                setDefaultFileType(undefined);
                              }
                            }
                            setSelectedSet(nextSet);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-accent text-accent-fg font-medium'
                              : 'bg-subtle text-ink-secondary hover:text-ink hover:bg-hover'
                          }`}
                        >
                          {isEn ? preset.labelEn : preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSet(new Set());
                      setDefaultFileType(undefined);
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {tr('清空重选', 'Clear All')}
                  </button>
                </div>

                {/* Fine-Grained File Types Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {PROJECT_FILE_TYPES.map((opt) => {
                    const checked = selectedSet.has(opt.id);
                    const count = typeCounts.byType[opt.id] || 0;
                    const optLabel = isEn ? opt.labelEn : opt.label;
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-colors cursor-pointer select-none ${
                          checked
                            ? 'border-hairline bg-subtle/45 hover:bg-subtle/80 text-ink'
                            : 'border-hairline/70 bg-transparent text-ink-muted opacity-65 hover:opacity-95 hover:bg-subtle/25'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleType(opt.id)}
                            aria-label={optLabel}
                            className="sr-only"
                          />
                          <span
                            aria-hidden="true"
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                              checked
                                ? 'bg-accent border-accent text-accent-fg'
                                : 'border-hairline bg-surface'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <FileTypeIcon
                            fileName={opt.sampleFileName}
                            className="w-4 h-4 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{optLabel}</div>
                            <div className="text-[11px] text-ink-muted truncate">
                              {opt.extensionsLabel}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`text-xs tabular-nums shrink-0 ${
                            count > 0 ? 'text-ink-secondary font-medium' : 'text-ink-muted/60'
                          }`}
                        >
                          {count}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {isEmptySelection && (
                  <p role="alert" className="text-xs text-amber-600 dark:text-amber-400">
                    {tr(
                      '请至少勾选一种要在该项目目录树中展示的文件类型。',
                      'Select at least one file type to display in this project tree.'
                    )}
                  </p>
                )}
              </section>
            </>
          ) : (
            /* Tab 2: Per-Project GitHub & Local Git Sync (Streamlined) */
            <div className="space-y-3.5">
              {!showSetupCard ? (
                /* State A: Already Linked -> Clean 2-Button Sync Card */
                <div className="rounded-2xl border border-hairline bg-surface p-4 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                          aria-hidden="true"
                        />
                        {remoteWebUrl ? (
                          <button
                            type="button"
                            onClick={() => void openExternalUrlNative(remoteWebUrl)}
                            title={tr(`在浏览器中打开 ${remoteWebUrl}`, `Open ${remoteWebUrl}`)}
                            className="group/repo inline-flex items-center gap-1.5 min-w-0 max-w-full text-sm font-semibold text-ink hover:text-accent font-mono transition-colors cursor-pointer"
                          >
                            <span className="truncate group-hover/repo:underline underline-offset-4">
                              {detectedRemoteDisplay}
                            </span>
                            <ExternalLink
                              className="w-3.5 h-3.5 shrink-0 text-ink-muted group-hover/repo:text-accent transition-colors"
                              aria-hidden="true"
                            />
                          </button>
                        ) : (
                          <span className="text-sm font-semibold text-ink font-mono truncate">
                            {detectedRemoteDisplay}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono bg-subtle text-ink-secondary border border-hairline">
                          <GitBranch className="w-3 h-3" aria-hidden="true" />
                          {branchInput.trim() || 'main'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap text-xs text-ink-muted">
                        <span>
                          {gitStatusLoading
                            ? tr('正在检查本地变更…', 'Checking local changes...')
                            : canUseLocalGit && useLocalGit
                              ? gitStatus?.changedCount
                                ? tr(
                                    `${gitStatus.changedCount} 项变更待同步`,
                                    `${gitStatus.changedCount} pending changes`
                                  )
                                : tr('本地工作区干净', 'Working tree clean')
                              : tr('GitHub 云端 API 模式', 'GitHub API mode')}
                        </span>
                        {folder.githubSync?.lastSyncedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {tr('上次同步 ', 'Last sync ')}
                              {new Date(folder.githubSync.lastSyncedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canUseLocalGit && (
                        <button
                          type="button"
                          onClick={() => void refreshLocalGitStatus()}
                          title={tr('刷新状态', 'Refresh status')}
                          className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${gitStatusLoading ? 'animate-spin' : ''}`}
                          />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (!repoInput.trim()) {
                            setRepoInput(detectedRemoteDisplay);
                          }
                          setSetupMode('link');
                          setEditingRemote(true);
                          setSyncNotice(null);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-hairline bg-subtle/40 hover:bg-subtle text-xs text-ink-secondary hover:text-ink transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {tr('更换仓库', 'Switch Repo')}
                      </button>
                    </div>
                  </div>

                  {/* Primary Actions: Just Push & Pull */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      data-testid="project-sync-push-btn"
                      disabled={Boolean(syncBusyAction)}
                      onClick={() => void handleRunProjectSync('push')}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-accent-fg hover:opacity-90 text-xs font-medium disabled:opacity-40 transition-opacity cursor-pointer"
                    >
                      <CloudUpload className="w-4 h-4" />
                      <span>
                        {syncBusyAction === 'push'
                          ? tr('正在推送同步…', 'Pushing...')
                          : tr('推送到远程', 'Push to Remote')}
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid="project-sync-pull-btn"
                      disabled={Boolean(syncBusyAction)}
                      onClick={() => void handleRunProjectSync('pull')}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-hairline bg-subtle/50 hover:bg-subtle text-xs font-medium text-ink disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <CloudDownload className="w-4 h-4" />
                      <span>
                        {syncBusyAction === 'pull'
                          ? tr('正在拉取远程…', 'Pulling...')
                          : tr('从远程拉取', 'Pull from Remote')}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                /* State B: Not Linked Yet or Switching Repo -> Clean 2-Way Choice */
                <div className="rounded-2xl border border-hairline bg-surface p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      role="tablist"
                      aria-label={tr('仓库绑定方式', 'Repository setup mode')}
                      className="inline-flex p-0.5 rounded-xl bg-subtle border border-hairline"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={setupMode === 'link'}
                        onClick={() => {
                          setSetupMode('link');
                          setSyncNotice(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                          setupMode === 'link'
                            ? 'bg-surface text-ink font-medium shadow-sm'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>{tr('关联已有仓库', 'Link Existing Repo')}</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={setupMode === 'create'}
                        onClick={() => {
                          setSetupMode('create');
                          setSyncNotice(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                          setupMode === 'create'
                            ? 'bg-surface text-ink font-medium shadow-sm'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{tr('新建 GitHub 仓库', 'Create New Repo')}</span>
                      </button>
                    </div>

                    {isLinkedRemote && (
                      <button
                        type="button"
                        onClick={() => {
                          setRepoInput(detectedRemoteDisplay);
                          setEditingRemote(false);
                          setSyncNotice(null);
                        }}
                        className="text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer"
                      >
                        {tr('取消更换', 'Cancel')}
                      </button>
                    )}
                  </div>

                  {setupMode === 'link' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-ink mb-1.5">
                          {tr('输入 GitHub 仓库地址', 'GitHub Repository')}
                        </label>
                        <input
                          data-testid="project-sync-repo-input"
                          type="text"
                          value={repoInput}
                          onChange={(e) => setRepoInput(e.target.value)}
                          placeholder="粘贴链接或输入 owner/repo，例如 a8655099449/my-notes"
                          className="w-full px-3 py-2 rounded-xl border border-hairline bg-subtle/30 text-xs text-ink font-mono focus:outline-none focus:border-accent"
                        />
                        <p className="text-[11px] text-ink-muted mt-1.5">
                          {tr(
                            '粘贴地址后直接点下方按钮即可，MarkLite 会自动完成本地初始化、关联远程并同步。',
                            'Paste any GitHub repo URL or owner/repo and click below — MarkLite initializes Git, links origin, and syncs automatically.'
                          )}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          data-testid="project-sync-push-btn"
                          disabled={Boolean(syncBusyAction) || !repoInput.trim()}
                          onClick={() => void handleRunProjectSync('push')}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-accent-fg hover:opacity-90 text-xs font-medium disabled:opacity-40 transition-opacity cursor-pointer"
                        >
                          <CloudUpload className="w-4 h-4" />
                          <span>
                            {syncBusyAction === 'push'
                              ? tr('正在关联并推送…', 'Linking & Pushing...')
                              : tr('关联并推送本地文件', 'Link & Push Local')}
                          </span>
                        </button>

                        <button
                          type="button"
                          data-testid="project-sync-pull-btn"
                          disabled={Boolean(syncBusyAction) || !repoInput.trim()}
                          onClick={() => void handleRunProjectSync('pull')}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-hairline bg-subtle/50 hover:bg-subtle text-xs font-medium text-ink disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <CloudDownload className="w-4 h-4" />
                          <span>
                            {syncBusyAction === 'pull'
                              ? tr('正在关联并拉取…', 'Linking & Pulling...')
                              : tr('关联并拉取远程文件', 'Link & Pull Remote')}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-ink mb-1.5">
                            {tr('新仓库名称（英文）', 'New Repository Name')}
                          </label>
                          <input
                            data-testid="project-init-repo-name"
                            type="text"
                            value={newRepoName}
                            onChange={(e) => setNewRepoName(e.target.value)}
                            placeholder="my-notes"
                            className="w-full px-3 py-2 rounded-xl border border-hairline bg-subtle/30 text-xs text-ink font-mono focus:outline-none focus:border-accent"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-ink mb-1.5">
                            {tr('仓库简介（可选）', 'Description (optional)')}
                          </label>
                          <input
                            type="text"
                            value={newRepoDesc}
                            onChange={(e) => setNewRepoDesc(e.target.value)}
                            placeholder={tr('MarkLite 云同步笔记库', 'Notes synced with MarkLite')}
                            className="w-full px-3 py-2 rounded-xl border border-hairline bg-subtle/30 text-xs text-ink focus:outline-none focus:border-accent"
                          />
                        </div>
                      </div>

                      {!githubToken.trim() && (
                        <div className="rounded-xl border border-hairline bg-subtle/35 p-3 space-y-2">
                          <div className="text-[11px] font-medium text-ink flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 text-ink-secondary" />
                            <span>
                              {tr(
                                '新建 GitHub 仓库需填写一次 Token（仅暂存内存）',
                                'GitHub Token required to create a new repository (session memory only)'
                              )}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="password"
                              autoComplete="off"
                              value={githubToken}
                              onChange={(e) => {
                                onGithubTokenChange?.(e.target.value);
                                if (verifiedLogin) setVerifiedLogin(null);
                              }}
                              placeholder="ghp_xxx / github_pat_xxx"
                              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs text-ink font-mono focus:outline-none focus:border-accent"
                            />
                            <button
                              type="button"
                              disabled={verifyingToken || !githubToken.trim()}
                              onClick={() => void handleVerifyToken()}
                              className="px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {verifyingToken ? tr('验证中…', 'Checking...') : tr('验证', 'Verify')}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-xs text-ink-secondary">
                          <input
                            type="checkbox"
                            checked={newRepoPrivate}
                            onChange={(e) => setNewRepoPrivate(e.target.checked)}
                            className="accent-current"
                          />
                          {newRepoPrivate ? (
                            <Lock className="w-3.5 h-3.5 text-ink-muted" />
                          ) : (
                            <Globe className="w-3.5 h-3.5 text-ink-muted" />
                          )}
                          <span>{tr('设为私有仓库（推荐）', 'Private repository (recommended)')}</span>
                        </label>

                        <button
                          type="button"
                          data-testid="project-init-create-btn"
                          disabled={Boolean(syncBusyAction) || !newRepoName.trim()}
                          onClick={() => void handleCreateAndInit()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-accent-fg text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>
                            {syncBusyAction === 'create-repo'
                              ? tr('正在创建并推送…', 'Creating & pushing...')
                              : tr('创建仓库并推送', 'Create Repo & Push')}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Sync Result Notice (with Backup Path / Conflict Copies details) */}
              {syncNotice && (
                <div
                  role={syncNotice.kind === 'error' ? 'alert' : 'status'}
                  data-testid="project-sync-notice"
                  className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed ${
                    syncNotice.kind === 'success'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {syncNotice.kind === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 space-y-1.5">
                    <div className="break-all">{syncNotice.text}</div>
                    {syncNotice.backupPath && (
                      <div className="text-[11px] font-mono bg-surface/70 border border-current/15 rounded-lg px-2 py-1 break-all">
                        {tr('远程备份目录：', 'Remote backup: ')}
                        {syncNotice.backupPath}
                      </div>
                    )}
                    {syncNotice.conflictFiles && syncNotice.conflictFiles.length > 0 && (
                      <div className="text-[11px] bg-surface/70 border border-current/15 rounded-lg px-2 py-1 space-y-0.5">
                        <div className="font-medium">
                          {tr('已保留的远程冲突副本：', 'Preserved remote conflict copies:')}
                        </div>
                        {syncNotice.conflictFiles.slice(0, 5).map((f) => (
                          <div key={f} className="font-mono break-all">
                            · {f}
                          </div>
                        ))}
                        {syncNotice.conflictFiles.length > 5 && (
                          <div>
                            {tr(
                              `… 等共 ${syncNotice.conflictFiles.length} 个文件`,
                              `... and ${syncNotice.conflictFiles.length - 5} more`
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Subtle 1-line safety guarantee */}
              <div className="px-1 text-[11px] text-ink-muted leading-relaxed">
                {tr(
                  '冲突自动保护：若远程与本地历史完全对不上，会先完整备份远程文件到本地旁侧目录再强制推送；若仅部分文件冲突，则自动保留双份文件并完成推送。',
                  'Auto conflict protection: unrelated remote histories are backed up locally before force-pushing; partial conflicts automatically keep both local and remote copies.'
                )}
              </div>

              {/* Collapsible Advanced Options (Collapsed by default so 95% of users never need it) */}
              <div className="rounded-xl border border-hairline bg-subtle/20 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-subtle/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-xs text-ink-secondary">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-ink-muted" />
                    <span className="font-medium">{tr('高级选项', 'Advanced Options')}</span>
                    <span className="text-[11px] text-ink-muted">
                      {tr('Token / 分支 / 提交说明 / 引擎', 'Token, branch, commit message')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-muted shrink-0">
                    {verifiedLogin && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        @{verifiedLogin}
                      </span>
                    )}
                    {showAdvanced ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </div>
                </button>

                {showAdvanced && (
                  <div className="px-3.5 pb-3.5 pt-2.5 border-t border-hairline/70 space-y-3">
                    {/* Token */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="project-sync-token-input"
                          className="text-[11px] font-medium text-ink-secondary"
                        >
                          {tr(
                            'GitHub Token（仅本机无 Git 凭据或新建仓库时需要）',
                            'GitHub Token (only needed for creating repos or without local Git credentials)'
                          )}
                        </label>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          id="project-sync-token-input"
                          data-testid="project-sync-token-input"
                          type="password"
                          autoComplete="off"
                          value={githubToken}
                          onChange={(e) => {
                            onGithubTokenChange?.(e.target.value);
                            if (verifiedLogin) setVerifiedLogin(null);
                          }}
                          placeholder="ghp_xxx / github_pat_xxx"
                          className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs text-ink font-mono focus:outline-none focus:border-accent"
                        />
                        <button
                          type="button"
                          disabled={verifyingToken || !githubToken.trim()}
                          onClick={() => void handleVerifyToken()}
                          className="px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs text-ink-secondary hover:text-ink hover:bg-subtle disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {verifyingToken
                            ? tr('验证中…', 'Checking...')
                            : tr('验证 Token', 'Verify')}
                        </button>
                      </div>
                    </div>

                    {/* Branch + Commit Message */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">
                          {tr('分支', 'Branch')}
                        </label>
                        <input
                          data-testid="project-sync-branch-input"
                          type="text"
                          value={branchInput}
                          onChange={(e) => setBranchInput(e.target.value)}
                          placeholder="main"
                          className="w-full px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs text-ink font-mono focus:outline-none focus:border-accent"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] text-ink-muted mb-1">
                          {tr('自定义提交说明（可选）', 'Commit Message (optional)')}
                        </label>
                        <input
                          type="text"
                          value={commitMessage}
                          onChange={(e) => setCommitMessage(e.target.value)}
                          placeholder="留空自动生成提交记录"
                          className="w-full px-3 py-1.5 rounded-lg border border-hairline bg-surface text-xs text-ink focus:outline-none focus:border-accent"
                        />
                      </div>
                    </div>

                    {/* Engine Toggle (Desktop only) */}
                    {canUseLocalGit && (
                      <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={useLocalGit}
                          onChange={(e) => setUseLocalGit(e.target.checked)}
                          className="accent-current"
                        />
                        <span>
                          {tr(
                            '优先使用本机 Git 客户端同步（推荐，免填 Token 且支持完整冲突保护）',
                            'Prefer local Git CLI (recommended: reuses OS credentials & smart conflict protection)'
                          )}
                        </span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-hairline bg-surface shrink-0">
          <div>
            {activeTab === 'files' && (!isAllSelected || Boolean(defaultFileType)) && (
              <button
                type="button"
                onClick={() => {
                  onSaveProjectSettings(folder.id, {
                    allowedFileTypes: undefined,
                    defaultFileType: undefined,
                    githubSync: folder.githubSync,
                  });
                  onClose();
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                {tr('恢复默认设置', 'Reset Defaults')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-hairline text-xs text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
            >
              {tr('取消', 'Cancel')}
            </button>
            <button
              type="button"
              data-testid="project-settings-save-btn"
              disabled={isEmptySelection}
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer whitespace-nowrap"
            >
              {tr('保存设置', 'Save Settings')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
