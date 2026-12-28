import type { PaletteCommandItem } from '../components/CommandPaletteModal';
import {
  buildServiceRuntimeKey,
  loadLaunchQuickIndex,
  resolveEffectiveServiceConfig,
  resolveServiceCwd,
  sortServicesByDependencies,
  type LaunchQuickIndexDoc,
  type LaunchServiceRuntimeState,
} from './launchCodec';
import {
  launchOpenInEditorNative,
  launchRunActionNative,
  launchStartServiceNative,
  launchStopAllNative,
  launchStopServiceNative,
  openExternalUrlNative,
} from './localFileBridge';

export interface BuildLaunchPaletteCommandsOptions {
  docs?: LaunchQuickIndexDoc[];
  runningStates?: LaunchServiceRuntimeState[];
  onNotify?: (msg: string) => void;
  onAfterRun?: () => void;
}

/**
 * Generates live Super Panel / Command Palette commands from recently opened `.launch` workspaces,
 * allowing one-keystroke start/stop, preset launch, WeChat DevTools quick actions, and stop-all
 * without leaving the current app or tab.
 */
export function buildLaunchPaletteCommands(
  options: BuildLaunchPaletteCommandsOptions = {}
): PaletteCommandItem[] {
  const docs = options.docs ?? loadLaunchQuickIndex();
  const runningByKey = new Map<string, LaunchServiceRuntimeState>();
  for (const st of options.runningStates || []) {
    runningByKey.set(st.serviceKey, st);
  }

  const out: PaletteCommandItem[] = [];
  const seenIds = new Set<string>();

  if (runningByKey.size > 0) {
    out.push({
      id: 'launch-stop-all-managed',
      label: `停止全部托管服务（当前 ${runningByKey.size} 个运行中）`,
      description: '安全清理所有由 MarkLite 启动的本地前后端服务进程树',
      keywords: ['stop', 'kill', 'launch', 'service', '停止', '关闭', '全部服务', '启动台'],
      run: () => {
        void launchStopAllNative().then((r) => {
          options.onNotify?.(`已停止 ${r.stopped} 个托管服务`);
          options.onAfterRun?.();
        });
      },
    });
  }

  for (const doc of docs) {
    const cfg = doc.config;
    if (!cfg || !Array.isArray(cfg.projects)) continue;

    // 1. Presets first
    for (const preset of cfg.presets || []) {
      const cmdId = `launch-preset-${doc.docKey}-${preset.id}`;
      if (seenIds.has(cmdId)) continue;
      seenIds.add(cmdId);

      const resolvedItems = preset.serviceRefs
        .map((ref) => {
          const [projId, svcId] = ref.split('/');
          const proj = cfg.projects.find((p) => p.id === projId);
          const svc = proj?.services.find((s) => s.id === svcId);
          if (!proj || !svc) return null;
          const eff = resolveEffectiveServiceConfig(svc);
          return {
            id: ref,
            dependsOn: (svc.dependsOn || []).map((d) =>
              d.includes('/') ? d : `${proj.id}/${d}`
            ),
            proj,
            svc,
            eff,
            cwd: resolveServiceCwd(proj, svc, doc.docFilePath),
            serviceKey: buildServiceRuntimeKey(
              proj,
              { cwd: svc.cwd, command: eff.command },
              doc.docFilePath
            ),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (resolvedItems.length === 0) continue;

      out.push({
        id: cmdId,
        label: `启动场景：${preset.name}`,
        description: `${cfg.title} · ${resolvedItems.map((i) => i.svc.name).join(' → ')}`,
        keywords: [
          'launch',
          'preset',
          '启动',
          '场景',
          '联调',
          preset.name,
          ...resolvedItems.map((i) => i.svc.name),
          ...resolvedItems.map((i) => i.proj.name),
        ],
        run: () => {
          const ordered = sortServicesByDependencies(resolvedItems);
          void (async () => {
            for (const item of ordered) {
              await launchStartServiceNative({
                serviceKey: item.serviceKey,
                cwd: item.cwd,
                command: item.eff.command,
                port: item.eff.port ?? null,
                env: item.eff.env,
              });
              const autoActions = (item.svc.actions || []).filter((a) => a.runOnStart);
              for (const act of autoActions) {
                window.setTimeout(() => {
                  void launchRunActionNative({
                    serviceKey: item.serviceKey,
                    actionLabel: act.label,
                    cwd: act.cwd?.trim()
                      ? resolveServiceCwd(item.proj, { cwd: act.cwd }, doc.docFilePath)
                      : item.cwd,
                    command: act.command,
                    env: item.eff.env,
                  });
                }, 800);
              }
            }
            options.onNotify?.(`已启动场景「${preset.name}」`);
            options.onAfterRun?.();
          })();
        },
      });
    }

    // 2. Individual services & quick actions
    for (const proj of cfg.projects) {
      for (const svc of proj.services) {
        const eff = resolveEffectiveServiceConfig(svc);
        const cwd = resolveServiceCwd(proj, svc, doc.docFilePath);
        const serviceKey = buildServiceRuntimeKey(
          proj,
          { cwd: svc.cwd, command: eff.command },
          doc.docFilePath
        );
        const runningState = runningByKey.get(serviceKey);
        const isRunning = Boolean(
          runningState &&
            (runningState.status === 'running' || runningState.status === 'starting')
        );

        const svcCmdId = `launch-svc-${serviceKey}`;
        if (!seenIds.has(svcCmdId)) {
          seenIds.add(svcCmdId);
          out.push({
            id: svcCmdId,
            label: isRunning
              ? `停止服务：${proj.name} · ${svc.name}`
              : `启动服务：${proj.name} · ${svc.name}`,
            description: `${isRunning ? '● 运行中 · ' : ''}${eff.port ? `:${eff.port} · ` : ''}${eff.command}`,
            keywords: [
              'launch',
              'service',
              'dev',
              isRunning ? 'stop 停止' : 'start 启动',
              proj.name,
              svc.name,
              eff.command,
              eff.port ? String(eff.port) : '',
            ],
            run: () => {
              if (isRunning) {
                void launchStopServiceNative(serviceKey, eff.port ?? null).then(() => {
                  options.onNotify?.(`已停止「${svc.name}」`);
                  options.onAfterRun?.();
                });
              } else {
                void launchStartServiceNative({
                  serviceKey,
                  cwd,
                  command: eff.command,
                  port: eff.port ?? null,
                  env: eff.env,
                }).then((res) => {
                  if (res.ok) {
                    const autoActions = (svc.actions || []).filter((a) => a.runOnStart);
                    for (const act of autoActions) {
                      window.setTimeout(() => {
                        void launchRunActionNative({
                          serviceKey,
                          actionLabel: act.label,
                          cwd: act.cwd?.trim()
                            ? resolveServiceCwd(proj, { cwd: act.cwd }, doc.docFilePath)
                            : cwd,
                          command: act.command,
                          env: eff.env,
                        });
                      }, 800);
                    }
                    options.onNotify?.(`已启动「${svc.name}」`);
                  } else {
                    options.onNotify?.(`启动「${svc.name}」失败：${res.error || ''}`);
                  }
                  options.onAfterRun?.();
                });
              }
            },
          });

          // If running and has URL, also provide quick open browser command
          if (isRunning && (runningState?.detectedUrl || eff.url || eff.port)) {
            const targetUrl =
              runningState?.detectedUrl || eff.url || `http://localhost:${eff.port}`;
            out.push({
              id: `launch-open-url-${serviceKey}`,
              label: `打开页面：${proj.name} · ${svc.name}`,
              description: targetUrl,
              keywords: ['open', 'url', 'browser', '打开', proj.name, svc.name],
              run: () => {
                void openExternalUrlNative(targetUrl);
                options.onAfterRun?.();
              },
            });
          }

          // Quick actions (e.g. WeChat DevTools Lite / Preview)
          for (const act of svc.actions || []) {
            const actCmdId = `launch-act-${serviceKey}-${act.id}`;
            if (seenIds.has(actCmdId)) continue;
            seenIds.add(actCmdId);
            out.push({
              id: actCmdId,
              label: `${act.label}：${svc.name}`,
              description: `${proj.name} · ${act.command}`,
              keywords: [
                'launch',
                'action',
                'wechat',
                'wechatide',
                '小程序',
                '模拟器',
                '预览',
                act.label,
                svc.name,
                proj.name,
              ],
              run: () => {
                void launchRunActionNative({
                  serviceKey,
                  actionLabel: act.label,
                  cwd: act.cwd?.trim()
                    ? resolveServiceCwd(proj, { cwd: act.cwd }, doc.docFilePath)
                    : cwd,
                  command: act.command,
                  env: eff.env,
                }).then((r) => {
                  options.onNotify?.(
                    r.ok ? `已执行「${act.label}」` : `执行「${act.label}」失败`
                  );
                  options.onAfterRun?.();
                });
              },
            });
          }
        }
      }

      // Project IDE shortcut
      if (proj.rootDir) {
        const ideId = `launch-ide-${proj.rootDir.toLowerCase()}`;
        if (!seenIds.has(ideId)) {
          seenIds.add(ideId);
          out.push({
            id: ideId,
            label: `用编辑器打开项目：${proj.name}`,
            description: proj.rootDir,
            keywords: ['code', 'cursor', 'vscode', 'ide', '打开项目', proj.name],
            run: () => {
              void launchOpenInEditorNative(proj.rootDir);
              options.onAfterRun?.();
            },
          });
        }
      }
    }
  }

  return out;
}
