import {
  extractZipEntry,
  extractZipEntryAsync,
  findZipEntry,
  indexZipEntries,
  indexZipEntriesAsync,
  readZipEntryHeadBytesAsync,
  type ZipArchiveIndex,
  type ZipByteSource,
  type ZipEntryMeta,
} from './appPackageZip';
import {
  normalizeApplePng,
  parsePlistBytes,
  type PlistValue,
} from './ipaParser';
import {
  findAxmlAttr,
  parseAndroidBinaryXml,
  parseAndroidResourcesArsc,
  resolveArscIconPaths,
  resolveArscString,
  type ArscTable,
} from './apkParser';

export type AppPackagePlatform = 'ios' | 'android';

export interface AppPermissionItem {
  key: string;
  description: string;
}

export interface AppPackageParsedResult {
  platform: AppPackagePlatform;
  fileName: string;
  fileSize: number;
  appName: string;
  versionName: string;
  versionCode: string;
  bundleId: string;
  minOsVersion: string;
  targetOsVersion: string;
  iconDataUrl: string | null;
  iconEntryPath: string | null;
  iconNote?: string;
  manifestPath: string;
  manifestSource: string;
  manifestFormat: 'xml';
  abis: string[];
  permissions: AppPermissionItem[];
  extraMeta: Array<{ label: string; value: string }>;
  entries: ZipEntryMeta[];
  archive: ZipArchiveIndex;
  arscTable: ArscTable | null;
}

export type AppEntryPreview =
  | {
      kind: 'text';
      language: 'xml' | 'json' | 'text';
      text: string;
      truncated: boolean;
      note?: string;
    }
  | {
      kind: 'image';
      dataUrl: string;
      mimeType: string;
      note?: string;
    }
  | {
      kind: 'binary';
      magicLabel: string;
      hexDump: string;
      size: number;
    };

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

const ANDROID_API_LABELS: Record<number, string> = {
  21: 'Android 5.0',
  22: 'Android 5.1',
  23: 'Android 6.0',
  24: 'Android 7.0',
  25: 'Android 7.1',
  26: 'Android 8.0',
  27: 'Android 8.1',
  28: 'Android 9',
  29: 'Android 10',
  30: 'Android 11',
  31: 'Android 12',
  32: 'Android 12L',
  33: 'Android 13',
  34: 'Android 14',
  35: 'Android 15',
  36: 'Android 16',
};

const COMMON_ANDROID_PERMISSIONS: Record<string, string> = {
  'android.permission.INTERNET': '访问网络',
  'android.permission.ACCESS_NETWORK_STATE': '查看网络状态',
  'android.permission.ACCESS_WIFI_STATE': '查看 Wi-Fi 状态',
  'android.permission.CAMERA': '使用相机拍照/录像',
  'android.permission.RECORD_AUDIO': '录制音频/麦克风',
  'android.permission.READ_EXTERNAL_STORAGE': '读取外部存储',
  'android.permission.WRITE_EXTERNAL_STORAGE': '写入外部存储',
  'android.permission.READ_MEDIA_IMAGES': '读取相册图片',
  'android.permission.READ_MEDIA_VIDEO': '读取相册视频',
  'android.permission.ACCESS_FINE_LOCATION': '获取精确位置',
  'android.permission.ACCESS_COARSE_LOCATION': '获取大致位置',
  'android.permission.POST_NOTIFICATIONS': '发送通知',
  'android.permission.BLUETOOTH': '使用蓝牙',
  'android.permission.BLUETOOTH_CONNECT': '连接蓝牙设备',
  'android.permission.VIBRATE': '控制振动',
  'android.permission.WAKE_LOCK': '防止设备休眠',
  'android.permission.REQUEST_INSTALL_PACKAGES': '请求安装应用包',
  'android.permission.READ_CONTACTS': '读取通讯录',
  'android.permission.CALL_PHONE': '拨打电话',
};

const COMMON_IOS_PERMISSION_LABELS: Record<string, string> = {
  NSCameraUsageDescription: '相机权限',
  NSPhotoLibraryUsageDescription: '相册读取权限',
  NSPhotoLibraryAddUsageDescription: '相册写入权限',
  NSMicrophoneUsageDescription: '麦克风权限',
  NSLocationWhenInUseUsageDescription: '使用期间定位权限',
  NSLocationAlwaysAndWhenInUseUsageDescription: '始终定位权限',
  NSFaceIDUsageDescription: '面容 ID 权限',
  NSBluetoothAlwaysUsageDescription: '蓝牙权限',
  NSContactsUsageDescription: '通讯录权限',
  NSCalendarsUsageDescription: '日历权限',
  NSUserTrackingUsageDescription: '跨应用追踪权限 (IDFA)',
  NSLocalNetworkUsageDescription: '本地网络权限',
};

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function getImageMimeFromName(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg') || lower.endsWith('.svgz')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

function asDict(v: PlistValue | undefined): Record<string, PlistValue> | null {
  if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Uint8Array)) {
    return v as Record<string, PlistValue>;
  }
  return null;
}

function asString(v: PlistValue | undefined): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

function collectIpaIconCandidates(
  plist: Record<string, PlistValue>,
  appPrefix: string,
  archive: ZipArchiveIndex
): ZipEntryMeta[] {
  const names: string[] = [];

  const pushIconFiles = (node: PlistValue | undefined) => {
    const dict = asDict(node);
    if (!dict) return;
    const primary = asDict(dict.CFBundlePrimaryIcon);
    const files = primary?.CFBundleIconFiles;
    if (Array.isArray(files)) {
      for (const f of files) {
        const s = asString(f);
        if (s) names.push(s);
      }
    }
    const iconName = asString(primary?.CFBundleIconName);
    if (iconName) names.push(iconName);
  };

  pushIconFiles(plist.CFBundleIcons);
  pushIconFiles(plist['CFBundleIcons~ipad']);
  if (Array.isArray(plist.CFBundleIconFiles)) {
    for (const f of plist.CFBundleIconFiles) {
      const s = asString(f);
      if (s) names.push(s);
    }
  }
  const singleIcon = asString(plist.CFBundleIconFile);
  if (singleIcon) names.push(singleIcon);

  const prefixLower = appPrefix.toLowerCase();
  const rootPngs = archive.entries.filter((e) => {
    if (e.isDirectory) return false;
    const lower = e.name.toLowerCase();
    if (!lower.startsWith(prefixLower) || !lower.endsWith('.png')) return false;
    const rel = e.name.slice(appPrefix.length);
    return !rel.includes('/');
  });

  const scored: Array<{ entry: ZipEntryMeta; score: number }> = [];
  for (const entry of rootPngs) {
    const base = entry.name.slice(appPrefix.length).toLowerCase();
    let score = 0;
    for (const cand of names) {
      const cLower = cand.toLowerCase().replace(/\.png$/, '');
      if (base === `${cLower}.png` || base.startsWith(cLower)) {
        score = Math.max(score, 1000);
      }
    }
    if (base.startsWith('appicon')) score = Math.max(score, 850);
    else if (base.startsWith('icon')) score = Math.max(score, 600);

    if (score === 0) continue;
    if (base.includes('@3x')) score += 180;
    else if (base.includes('@2x')) score += 120;
    if (base.includes('60x60') || base.includes('76x76') || base.includes('1024')) score += 90;
    // Prefer larger file size among matching icons for crispness
    score += Math.min(80, Math.floor(entry.uncompressedSize / 1024));
    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.entry);
}

function parseIpaPackage(
  archive: ZipArchiveIndex,
  fileName: string
): AppPackageParsedResult {
  // Locate top-level Payload/<App>.app/Info.plist
  const infoEntry = archive.entries.find(
    (e) =>
      !e.isDirectory &&
      /^Payload\/[^/]+\.app\/Info\.plist$/i.test(e.name)
  );
  if (!infoEntry) {
    throw new Error('未在 IPA 安装包内找到 Payload/*.app/Info.plist');
  }

  const appPrefix = infoEntry.name.replace(/Info\.plist$/i, '');
  const appFolderName =
    appPrefix.match(/^Payload\/([^/]+)\.app\/$/i)?.[1] || fileName.replace(/\.ipa$/i, '');

  const plistBytes = extractZipEntry(archive, infoEntry);
  const parsedPlist = parsePlistBytes(plistBytes);
  const dict = asDict(parsedPlist.value) || {};

  // Check Simplified Chinese localized display name if available
  let localizedName = '';
  const zhStringsEntry =
    findZipEntry(archive, `${appPrefix}zh-Hans.lproj/InfoPlist.strings`) ||
    findZipEntry(archive, `${appPrefix}zh_CN.lproj/InfoPlist.strings`);
  if (zhStringsEntry) {
    try {
      const zhBytes = extractZipEntry(archive, zhStringsEntry, 2 * 1024 * 1024);
      if (zhBytes.length >= 8 && zhBytes[0] === 0x62 && zhBytes[1] === 0x70) {
        const zhDict = asDict(parsePlistBytes(zhBytes).value);
        localizedName =
          asString(zhDict?.CFBundleDisplayName) || asString(zhDict?.CFBundleName);
      } else {
        const txt = utf8Decoder.decode(zhBytes);
        const m = txt.match(/["']?CFBundleDisplayName["']?\s*=\s*"([^"]+)"/);
        if (m) localizedName = m[1].trim();
      }
    } catch {
      // Ignore optional localization decode errors
    }
  }

  const appName =
    localizedName ||
    asString(dict.CFBundleDisplayName) ||
    asString(dict.CFBundleName) ||
    asString(dict.CFBundleExecutable) ||
    appFolderName;

  const versionName = asString(dict.CFBundleShortVersionString) || '—';
  const versionCode = asString(dict.CFBundleVersion) || '—';
  const bundleId = asString(dict.CFBundleIdentifier) || '—';
  const minOsRaw = asString(dict.MinimumOSVersion);
  const minOsVersion = minOsRaw ? `iOS ${minOsRaw}+` : '—';
  const sdkName = asString(dict.DTSDKName) || asString(dict.DTPlatformVersion);
  const targetOsVersion = sdkName || '—';

  // Extract permissions (NS*UsageDescription)
  const permissions: AppPermissionItem[] = [];
  for (const [k, v] of Object.entries(dict)) {
    if (k.startsWith('NS') && k.endsWith('UsageDescription')) {
      const reason = asString(v);
      const label = COMMON_IOS_PERMISSION_LABELS[k];
      permissions.push({
        key: k,
        description: label ? `${label}${reason ? `：${reason}` : ''}` : reason || '系统隐私权限',
      });
    }
  }

  // Extract device families & architectures
  const extraMeta: Array<{ label: string; value: string }> = [];
  const deviceFamilies = Array.isArray(dict.UIDeviceFamily)
    ? dict.UIDeviceFamily.map((f) =>
        Number(f) === 1 ? 'iPhone' : Number(f) === 2 ? 'iPad' : `Device(${f})`
      )
    : [];
  if (deviceFamilies.length > 0) {
    extraMeta.push({ label: '支持设备', value: deviceFamilies.join(' / ') });
  }
  const xcodeVer = asString(dict.DTXcodeBuild) || asString(dict.DTXcode);
  if (xcodeVer) {
    extraMeta.push({ label: '构建工具', value: `Xcode ${xcodeVer}` });
  }
  const hasProvision = Boolean(findZipEntry(archive, `${appPrefix}embedded.mobileprovision`));
  extraMeta.push({
    label: '描述文件',
    value: hasProvision ? '含 embedded.mobileprovision' : '未包含',
  });

  // Extract & decode Apple CgBI PNG App Icon
  let iconDataUrl: string | null = null;
  let iconEntryPath: string | null = null;
  let iconNote: string | undefined;

  const iconCandidates = collectIpaIconCandidates(dict, appPrefix, archive);
  for (const cand of iconCandidates) {
    try {
      const rawPng = extractZipEntry(archive, cand, 8 * 1024 * 1024);
      const standardPng = normalizeApplePng(rawPng);
      iconDataUrl = `data:image/png;base64,${bytesToBase64(standardPng)}`;
      iconEntryPath = cand.name;
      break;
    } catch {
      // Try next candidate
    }
  }

  if (!iconDataUrl && findZipEntry(archive, `${appPrefix}Assets.car`)) {
    iconNote = '图标资源已编译封入 Assets.car（无散装 AppIcon PNG）';
  }

  const abis: string[] = [];
  if (Array.isArray(dict.UIRequiredDeviceCapabilities)) {
    for (const cap of dict.UIRequiredDeviceCapabilities) {
      const s = asString(cap);
      if (s === 'arm64' || s === 'armv7') abis.push(s);
    }
  }

  return {
    platform: 'ios',
    fileName,
    fileSize: archive.fileSize,
    appName,
    versionName,
    versionCode,
    bundleId,
    minOsVersion,
    targetOsVersion,
    iconDataUrl,
    iconEntryPath,
    iconNote,
    manifestPath: infoEntry.name,
    manifestSource: parsedPlist.xmlSource,
    manifestFormat: 'xml',
    abis: abis.length > 0 ? abis : ['arm64'],
    permissions,
    extraMeta,
    entries: archive.entries,
    archive,
    arscTable: null,
  };
}

function formatAndroidApi(raw: string): string {
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n)) return raw || '—';
  const label = ANDROID_API_LABELS[n];
  return label ? `API ${n} (${label})` : `API ${n}`;
}

function parseApkPackage(
  archive: ZipArchiveIndex,
  fileName: string
): AppPackageParsedResult {
  const manifestEntry = findZipEntry(archive, 'AndroidManifest.xml');
  if (!manifestEntry) {
    throw new Error('未在 APK 安装包内找到 AndroidManifest.xml');
  }

  let arscTable: ArscTable | null = null;
  const arscEntry = findZipEntry(archive, 'resources.arsc');
  if (arscEntry) {
    try {
      const arscBytes = extractZipEntry(archive, arscEntry, 64 * 1024 * 1024);
      arscTable = parseAndroidResourcesArsc(arscBytes);
    } catch {
      arscTable = null;
    }
  }

  const manifestBytes = extractZipEntry(archive, manifestEntry, 16 * 1024 * 1024);
  const parsedXml = parseAndroidBinaryXml(manifestBytes, arscTable);
  const root = parsedXml.root;

  const packageName =
    findAxmlAttr(root, 'package')?.displayValue || fileName.replace(/\.apk$/i, '');

  const versionNameAttr = findAxmlAttr(root, 'versionName', 0x0101021c);
  const versionName =
    (versionNameAttr?.valueType === 0x01
      ? resolveArscString(arscTable, versionNameAttr.intValue)
      : versionNameAttr?.displayValue) || '—';

  const versionCodeAttr = findAxmlAttr(root, 'versionCode', 0x0101021b);
  const versionCode = versionCodeAttr?.displayValue || '—';

  const usesSdk = root?.children.find((c) => c.name === 'uses-sdk');
  const minSdkRaw =
    findAxmlAttr(usesSdk, 'minSdkVersion', 0x0101020c)?.displayValue || '';
  const targetSdkRaw =
    findAxmlAttr(usesSdk, 'targetSdkVersion', 0x01010270)?.displayValue || '';
  const compileSdkRaw =
    findAxmlAttr(root, 'compileSdkVersion')?.displayValue || '';

  const appEl = root?.children.find((c) => c.name === 'application');
  const labelAttr = findAxmlAttr(appEl, 'label', 0x01010001);
  let appName = '';
  if (labelAttr) {
    if (labelAttr.valueType === 0x01) {
      appName = resolveArscString(arscTable, labelAttr.intValue) || '';
    } else {
      appName = labelAttr.displayValue;
    }
  }
  if (!appName || appName.startsWith('@0x')) {
    appName = packageName.split('.').pop() || fileName.replace(/\.apk$/i, '');
  }

  // Extract permissions
  const permissions: AppPermissionItem[] = [];
  const seenPerms = new Set<string>();
  for (const child of root?.children ?? []) {
    if (child.name === 'uses-permission' || child.name === 'uses-permission-sdk-23') {
      const pName = findAxmlAttr(child, 'name', 0x01010003)?.displayValue;
      if (pName && !seenPerms.has(pName)) {
        seenPerms.add(pName);
        permissions.push({
          key: pName,
          description: COMMON_ANDROID_PERMISSIONS[pName] || '应用声明权限',
        });
      }
    }
  }

  // Detect native ABIs & DEX counts
  const abiSet = new Set<string>();
  let dexCount = 0;
  let hasSignature = false;
  for (const e of archive.entries) {
    const libMatch = e.name.match(/^lib\/([^/]+)\/[^/]+\.so$/i);
    if (libMatch) abiSet.add(libMatch[1]);
    if (/^classes\d*\.dex$/i.test(e.name)) dexCount += 1;
    if (/^META-INF\/.+\.(RSA|DSA|EC)$/i.test(e.name)) hasSignature = true;
  }

  // Resolve App Icon (supports raster mipmap/drawable + adaptive-icon XML foreground extraction)
  const iconCandidatePaths: string[] = [];
  const pushIconAttr = (attr?: ReturnType<typeof findAxmlAttr>) => {
    if (!attr) return;
    if (attr.valueType === 0x01) {
      iconCandidatePaths.push(...resolveArscIconPaths(arscTable, attr.intValue));
    } else if (attr.displayValue && !attr.displayValue.startsWith('@0x')) {
      iconCandidatePaths.push(attr.displayValue);
    }
  };
  pushIconAttr(findAxmlAttr(appEl, 'icon', 0x01010002));
  pushIconAttr(findAxmlAttr(appEl, 'roundIcon', 0x0101052c));

  const tryExtractRaster = (zipPath: string): { dataUrl: string; path: string } | null => {
    const entry = findZipEntry(archive, zipPath);
    if (!entry || entry.isDirectory) return null;
    const lower = entry.name.toLowerCase();
    if (!/\.(png|webp|jpe?g|gif)$/.test(lower)) return null;
    try {
      const imgBytes = extractZipEntry(archive, entry, 8 * 1024 * 1024);
      const mime = getImageMimeFromName(entry.name);
      return {
        dataUrl: `data:${mime};base64,${bytesToBase64(imgBytes)}`,
        path: entry.name,
      };
    } catch {
      return null;
    }
  };

  let iconDataUrl: string | null = null;
  let iconEntryPath: string | null = null;
  let iconNote: string | undefined;

  // Pass 1: Direct raster candidates from resources.arsc
  for (const p of iconCandidatePaths) {
    const found = tryExtractRaster(p);
    if (found) {
      iconDataUrl = found.dataUrl;
      iconEntryPath = found.path;
      break;
    }
  }

  // Pass 2: Adaptive Icon XML (<adaptive-icon><foreground android:drawable="..." /></adaptive-icon>)
  if (!iconDataUrl) {
    for (const p of iconCandidatePaths) {
      if (!p.toLowerCase().endsWith('.xml')) continue;
      const xmlEntry = findZipEntry(archive, p);
      if (!xmlEntry) continue;
      try {
        const xmlBytes = extractZipEntry(archive, xmlEntry, 2 * 1024 * 1024);
        const adaptiveXml = parseAndroidBinaryXml(xmlBytes, arscTable);
        const fg = adaptiveXml.root?.children.find((c) => c.name === 'foreground');
        const drawableAttr = findAxmlAttr(fg, 'drawable', 0x01010199);
        if (drawableAttr && drawableAttr.valueType === 0x01) {
          for (const fgPath of resolveArscIconPaths(arscTable, drawableAttr.intValue)) {
            const found = tryExtractRaster(fgPath);
            if (found) {
              iconDataUrl = found.dataUrl;
              iconEntryPath = found.path;
              break;
            }
          }
        }
        if (iconDataUrl) break;
      } catch {
        // Ignore malformed adaptive icon XML
      }
    }
  }

  // Pass 3: Fallback scan for conventional ic_launcher PNG/WebP inside res/mipmap-* or res/drawable-*
  if (!iconDataUrl) {
    const fallbackIcons = archive.entries
      .filter(
        (e) =>
          !e.isDirectory &&
          /^res\/(mipmap|drawable)[^/]*\/.*ic_launcher[^/]*\.(png|webp)$/i.test(e.name)
      )
      .sort((a, b) => {
        const rank = (n: string) =>
          n.includes('xxxhdpi')
            ? 500
            : n.includes('xxhdpi')
              ? 400
              : n.includes('xhdpi')
                ? 300
                : n.includes('hdpi')
                  ? 200
                  : 100;
        return rank(b.name) - rank(a.name) || b.uncompressedSize - a.uncompressedSize;
      });
    for (const fb of fallbackIcons) {
      const found = tryExtractRaster(fb.name);
      if (found) {
        iconDataUrl = found.dataUrl;
        iconEntryPath = found.path;
        break;
      }
    }
  }

  if (!iconDataUrl && iconCandidatePaths.some((p) => p.toLowerCase().endsWith('.xml'))) {
    iconNote = '该应用使用纯矢量 Adaptive Icon XML（未内嵌位图 PNG）';
  }

  const extraMeta: Array<{ label: string; value: string }> = [
    { label: 'DEX 分包', value: dexCount > 0 ? `${dexCount} 个 classes.dex` : '无' },
    { label: '签名文件', value: hasSignature ? '包含 v1 META-INF 签名' : 'v2/v3 APK 签名块或未签名' },
  ];
  if (compileSdkRaw) {
    extraMeta.push({ label: '编译 SDK', value: formatAndroidApi(compileSdkRaw) });
  }

  return {
    platform: 'android',
    fileName,
    fileSize: archive.fileSize,
    appName,
    versionName,
    versionCode,
    bundleId: packageName,
    minOsVersion: minSdkRaw ? formatAndroidApi(minSdkRaw) : '—',
    targetOsVersion: targetSdkRaw ? formatAndroidApi(targetSdkRaw) : '—',
    iconDataUrl,
    iconEntryPath,
    iconNote,
    manifestPath: manifestEntry.name,
    manifestSource: parsedXml.xmlSource,
    manifestFormat: 'xml',
    abis: Array.from(abiSet).sort(),
    permissions,
    extraMeta,
    entries: archive.entries,
    archive,
    arscTable,
  };
}

async function parseIpaPackageAsync(
  archive: ZipArchiveIndex,
  fileName: string
): Promise<AppPackageParsedResult> {
  const infoEntry = archive.entries.find(
    (e) =>
      !e.isDirectory &&
      /^Payload\/[^/]+\.app\/Info\.plist$/i.test(e.name)
  );
  if (!infoEntry) {
    throw new Error('未在 IPA 安装包内找到 Payload/*.app/Info.plist');
  }

  const appPrefix = infoEntry.name.replace(/Info\.plist$/i, '');
  const appFolderName =
    appPrefix.match(/^Payload\/([^/]+)\.app\/$/i)?.[1] || fileName.replace(/\.ipa$/i, '');

  const plistBytes = await extractZipEntryAsync(archive, infoEntry);
  const parsedPlist = parsePlistBytes(plistBytes);
  const dict = asDict(parsedPlist.value) || {};

  let localizedName = '';
  const zhStringsEntry =
    findZipEntry(archive, `${appPrefix}zh-Hans.lproj/InfoPlist.strings`) ||
    findZipEntry(archive, `${appPrefix}zh_CN.lproj/InfoPlist.strings`);
  if (zhStringsEntry) {
    try {
      const zhBytes = await extractZipEntryAsync(archive, zhStringsEntry, 2 * 1024 * 1024);
      if (zhBytes.length >= 8 && zhBytes[0] === 0x62 && zhBytes[1] === 0x70) {
        const zhDict = asDict(parsePlistBytes(zhBytes).value);
        localizedName =
          asString(zhDict?.CFBundleDisplayName) || asString(zhDict?.CFBundleName);
      } else {
        const txt = utf8Decoder.decode(zhBytes);
        const m = txt.match(/["']?CFBundleDisplayName["']?\s*=\s*"([^"]+)"/);
        if (m) localizedName = m[1].trim();
      }
    } catch {
      // Ignore optional localization decode errors
    }
  }

  const appName =
    localizedName ||
    asString(dict.CFBundleDisplayName) ||
    asString(dict.CFBundleName) ||
    asString(dict.CFBundleExecutable) ||
    appFolderName;

  const versionName = asString(dict.CFBundleShortVersionString) || '—';
  const versionCode = asString(dict.CFBundleVersion) || '—';
  const bundleId = asString(dict.CFBundleIdentifier) || '—';
  const minOsRaw = asString(dict.MinimumOSVersion);
  const minOsVersion = minOsRaw ? `iOS ${minOsRaw}+` : '—';
  const sdkName = asString(dict.DTSDKName) || asString(dict.DTPlatformVersion);
  const targetOsVersion = sdkName || '—';

  const permissions: AppPermissionItem[] = [];
  for (const [k, v] of Object.entries(dict)) {
    if (k.startsWith('NS') && k.endsWith('UsageDescription')) {
      const reason = asString(v);
      const label = COMMON_IOS_PERMISSION_LABELS[k];
      permissions.push({
        key: k,
        description: label ? `${label}${reason ? `：${reason}` : ''}` : reason || '系统隐私权限',
      });
    }
  }

  const extraMeta: Array<{ label: string; value: string }> = [];
  const deviceFamilies = Array.isArray(dict.UIDeviceFamily)
    ? dict.UIDeviceFamily.map((f) =>
        Number(f) === 1 ? 'iPhone' : Number(f) === 2 ? 'iPad' : `Device(${f})`
      )
    : [];
  if (deviceFamilies.length > 0) {
    extraMeta.push({ label: '支持设备', value: deviceFamilies.join(' / ') });
  }
  const xcodeVer = asString(dict.DTXcodeBuild) || asString(dict.DTXcode);
  if (xcodeVer) {
    extraMeta.push({ label: '构建工具', value: `Xcode ${xcodeVer}` });
  }
  const hasProvision = Boolean(findZipEntry(archive, `${appPrefix}embedded.mobileprovision`));
  extraMeta.push({
    label: '描述文件',
    value: hasProvision ? '含 embedded.mobileprovision' : '未包含',
  });

  let iconDataUrl: string | null = null;
  let iconEntryPath: string | null = null;
  let iconNote: string | undefined;

  const iconCandidates = collectIpaIconCandidates(dict, appPrefix, archive);
  for (const cand of iconCandidates) {
    try {
      const rawPng = await extractZipEntryAsync(archive, cand, 8 * 1024 * 1024);
      const standardPng = normalizeApplePng(rawPng);
      iconDataUrl = `data:image/png;base64,${bytesToBase64(standardPng)}`;
      iconEntryPath = cand.name;
      break;
    } catch {
      // Try next candidate
    }
  }

  if (!iconDataUrl && findZipEntry(archive, `${appPrefix}Assets.car`)) {
    iconNote = '图标资源已编译封入 Assets.car（无散装 AppIcon PNG）';
  }

  const abis: string[] = [];
  if (Array.isArray(dict.UIRequiredDeviceCapabilities)) {
    for (const cap of dict.UIRequiredDeviceCapabilities) {
      const s = asString(cap);
      if (s === 'arm64' || s === 'armv7') abis.push(s);
    }
  }

  return {
    platform: 'ios',
    fileName,
    fileSize: archive.fileSize,
    appName,
    versionName,
    versionCode,
    bundleId,
    minOsVersion,
    targetOsVersion,
    iconDataUrl,
    iconEntryPath,
    iconNote,
    manifestPath: infoEntry.name,
    manifestSource: parsedPlist.xmlSource,
    manifestFormat: 'xml',
    abis: abis.length > 0 ? abis : ['arm64'],
    permissions,
    extraMeta,
    entries: archive.entries,
    archive,
    arscTable: null,
  };
}

async function parseApkPackageAsync(
  archive: ZipArchiveIndex,
  fileName: string
): Promise<AppPackageParsedResult> {
  const manifestEntry = findZipEntry(archive, 'AndroidManifest.xml');
  if (!manifestEntry) {
    throw new Error('未在 APK 安装包内找到 AndroidManifest.xml');
  }

  let arscTable: ArscTable | null = null;
  const arscEntry = findZipEntry(archive, 'resources.arsc');
  if (arscEntry) {
    try {
      const arscBytes = await extractZipEntryAsync(archive, arscEntry, 64 * 1024 * 1024);
      arscTable = parseAndroidResourcesArsc(arscBytes);
    } catch {
      arscTable = null;
    }
  }

  const manifestBytes = await extractZipEntryAsync(archive, manifestEntry, 16 * 1024 * 1024);
  const parsedXml = parseAndroidBinaryXml(manifestBytes, arscTable);
  const root = parsedXml.root;

  const packageName =
    findAxmlAttr(root, 'package')?.displayValue || fileName.replace(/\.apk$/i, '');

  const versionNameAttr = findAxmlAttr(root, 'versionName', 0x0101021c);
  const versionName =
    (versionNameAttr?.valueType === 0x01
      ? resolveArscString(arscTable, versionNameAttr.intValue)
      : versionNameAttr?.displayValue) || '—';

  const versionCodeAttr = findAxmlAttr(root, 'versionCode', 0x0101021b);
  const versionCode = versionCodeAttr?.displayValue || '—';

  const usesSdk = root?.children.find((c) => c.name === 'uses-sdk');
  const minSdkRaw =
    findAxmlAttr(usesSdk, 'minSdkVersion', 0x0101020c)?.displayValue || '';
  const targetSdkRaw =
    findAxmlAttr(usesSdk, 'targetSdkVersion', 0x01010270)?.displayValue || '';
  const compileSdkRaw =
    findAxmlAttr(root, 'compileSdkVersion')?.displayValue || '';

  const appEl = root?.children.find((c) => c.name === 'application');
  const labelAttr = findAxmlAttr(appEl, 'label', 0x01010001);
  let appName = '';
  if (labelAttr) {
    if (labelAttr.valueType === 0x01) {
      appName = resolveArscString(arscTable, labelAttr.intValue) || '';
    } else {
      appName = labelAttr.displayValue;
    }
  }
  if (!appName || appName.startsWith('@0x')) {
    appName = packageName.split('.').pop() || fileName.replace(/\.apk$/i, '');
  }

  const permissions: AppPermissionItem[] = [];
  const seenPerms = new Set<string>();
  for (const child of root?.children ?? []) {
    if (child.name === 'uses-permission' || child.name === 'uses-permission-sdk-23') {
      const pName = findAxmlAttr(child, 'name', 0x01010003)?.displayValue;
      if (pName && !seenPerms.has(pName)) {
        seenPerms.add(pName);
        permissions.push({
          key: pName,
          description: COMMON_ANDROID_PERMISSIONS[pName] || '应用声明权限',
        });
      }
    }
  }

  const abiSet = new Set<string>();
  let dexCount = 0;
  let hasSignature = false;
  for (const e of archive.entries) {
    const libMatch = e.name.match(/^lib\/([^/]+)\/[^/]+\.so$/i);
    if (libMatch) abiSet.add(libMatch[1]);
    if (/^classes\d*\.dex$/i.test(e.name)) dexCount += 1;
    if (/^META-INF\/.+\.(RSA|DSA|EC)$/i.test(e.name)) hasSignature = true;
  }

  const iconCandidatePaths: string[] = [];
  const pushIconAttr = (attr?: ReturnType<typeof findAxmlAttr>) => {
    if (!attr) return;
    if (attr.valueType === 0x01) {
      iconCandidatePaths.push(...resolveArscIconPaths(arscTable, attr.intValue));
    } else if (attr.displayValue && !attr.displayValue.startsWith('@0x')) {
      iconCandidatePaths.push(attr.displayValue);
    }
  };
  pushIconAttr(findAxmlAttr(appEl, 'icon', 0x01010002));
  pushIconAttr(findAxmlAttr(appEl, 'roundIcon', 0x0101052c));

  const tryExtractRasterAsync = async (
    zipPath: string
  ): Promise<{ dataUrl: string; path: string } | null> => {
    const entry = findZipEntry(archive, zipPath);
    if (!entry || entry.isDirectory) return null;
    const lower = entry.name.toLowerCase();
    if (!/\.(png|webp|jpe?g|gif)$/.test(lower)) return null;
    try {
      const imgBytes = await extractZipEntryAsync(archive, entry, 8 * 1024 * 1024);
      const mime = getImageMimeFromName(entry.name);
      return {
        dataUrl: `data:${mime};base64,${bytesToBase64(imgBytes)}`,
        path: entry.name,
      };
    } catch {
      return null;
    }
  };

  let iconDataUrl: string | null = null;
  let iconEntryPath: string | null = null;
  let iconNote: string | undefined;

  for (const p of iconCandidatePaths) {
    const found = await tryExtractRasterAsync(p);
    if (found) {
      iconDataUrl = found.dataUrl;
      iconEntryPath = found.path;
      break;
    }
  }

  if (!iconDataUrl) {
    for (const p of iconCandidatePaths) {
      if (!p.toLowerCase().endsWith('.xml')) continue;
      const xmlEntry = findZipEntry(archive, p);
      if (!xmlEntry) continue;
      try {
        const xmlBytes = await extractZipEntryAsync(archive, xmlEntry, 2 * 1024 * 1024);
        const adaptiveXml = parseAndroidBinaryXml(xmlBytes, arscTable);
        const fg = adaptiveXml.root?.children.find((c) => c.name === 'foreground');
        const drawableAttr = findAxmlAttr(fg, 'drawable', 0x01010199);
        if (drawableAttr && drawableAttr.valueType === 0x01) {
          for (const fgPath of resolveArscIconPaths(arscTable, drawableAttr.intValue)) {
            const found = await tryExtractRasterAsync(fgPath);
            if (found) {
              iconDataUrl = found.dataUrl;
              iconEntryPath = found.path;
              break;
            }
          }
        }
        if (iconDataUrl) break;
      } catch {
        // Ignore malformed adaptive icon XML
      }
    }
  }

  if (!iconDataUrl) {
    const fallbackIcons = archive.entries
      .filter(
        (e) =>
          !e.isDirectory &&
          /^res\/(mipmap|drawable)[^/]*\/.*ic_launcher[^/]*\.(png|webp)$/i.test(e.name)
      )
      .sort((a, b) => {
        const rank = (n: string) =>
          n.includes('xxxhdpi')
            ? 500
            : n.includes('xxhdpi')
              ? 400
              : n.includes('xhdpi')
                ? 300
                : n.includes('hdpi')
                  ? 200
                  : 100;
        return rank(b.name) - rank(a.name) || b.uncompressedSize - a.uncompressedSize;
      });
    for (const fb of fallbackIcons) {
      const found = await tryExtractRasterAsync(fb.name);
      if (found) {
        iconDataUrl = found.dataUrl;
        iconEntryPath = found.path;
        break;
      }
    }
  }

  if (!iconDataUrl && iconCandidatePaths.some((p) => p.toLowerCase().endsWith('.xml'))) {
    iconNote = '该应用使用纯矢量 Adaptive Icon XML（未内嵌位图 PNG）';
  }

  const extraMeta: Array<{ label: string; value: string }> = [
    { label: 'DEX 分包', value: dexCount > 0 ? `${dexCount} 个 classes.dex` : '无' },
    { label: '签名文件', value: hasSignature ? '包含 v1 META-INF 签名' : 'v2/v3 APK 签名块或未签名' },
  ];
  if (compileSdkRaw) {
    extraMeta.push({ label: '编译 SDK', value: formatAndroidApi(compileSdkRaw) });
  }

  return {
    platform: 'android',
    fileName,
    fileSize: archive.fileSize,
    appName,
    versionName,
    versionCode,
    bundleId: packageName,
    minOsVersion: minSdkRaw ? formatAndroidApi(minSdkRaw) : '—',
    targetOsVersion: targetSdkRaw ? formatAndroidApi(targetSdkRaw) : '—',
    iconDataUrl,
    iconEntryPath,
    iconNote,
    manifestPath: manifestEntry.name,
    manifestSource: parsedXml.xmlSource,
    manifestFormat: 'xml',
    abis: Array.from(abiSet).sort(),
    permissions,
    extraMeta,
    entries: archive.entries,
    archive,
    arscTable,
  };
}

/**
 * Streaming / random-access `.ipa` / `.apk` parser that reads only the ZIP directory
 * plus manifest/resources/icon on demand (milliseconds even for 300MB-1GB+ packages).
 */
export async function parseAppPackageSource(
  source: ZipByteSource,
  fileName = 'app.apk'
): Promise<AppPackageParsedResult> {
  const archive = await indexZipEntriesAsync(source);
  const lowerName = fileName.toLowerCase();
  const hasIpaPlist = archive.entries.some(
    (e) => !e.isDirectory && /^Payload\/[^/]+\.app\/Info\.plist$/i.test(e.name)
  );
  const hasApkManifest = Boolean(findZipEntry(archive, 'AndroidManifest.xml'));

  if (lowerName.endsWith('.ipa') || (hasIpaPlist && !hasApkManifest)) {
    return parseIpaPackageAsync(archive, fileName);
  }
  if (lowerName.endsWith('.apk') || hasApkManifest) {
    return parseApkPackageAsync(archive, fileName);
  }
  throw new Error('未能识别为有效的 .ipa 或 .apk 安装包（缺少 Info.plist 或 AndroidManifest.xml）');
}

/**
 * Parses an `.ipa` or `.apk` package buffer using fast Central-Directory indexing
 * (never decompressing the full package).
 */
export function parseAppPackageBytes(
  bytes: Uint8Array,
  fileName = 'app.apk'
): AppPackageParsedResult {
  const archive = indexZipEntries(bytes);
  const lowerName = fileName.toLowerCase();
  const hasIpaPlist = archive.entries.some(
    (e) => !e.isDirectory && /^Payload\/[^/]+\.app\/Info\.plist$/i.test(e.name)
  );
  const hasApkManifest = Boolean(findZipEntry(archive, 'AndroidManifest.xml'));

  if (lowerName.endsWith('.ipa') || (hasIpaPlist && !hasApkManifest)) {
    return parseIpaPackage(archive, fileName);
  }
  if (lowerName.endsWith('.apk') || hasApkManifest) {
    return parseApkPackage(archive, fileName);
  }
  throw new Error('未能识别为有效的 .ipa 或 .apk 安装包（缺少 Info.plist 或 AndroidManifest.xml）');
}

function detectBinaryMagicLabel(bytes: Uint8Array): string {
  if (bytes.length >= 4) {
    const ascii4 = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (ascii4 === 'dex\n') return 'Android DEX 字节码 (Dalvik Executable)';
    if (bytes[0] === 0x7f && ascii4.slice(1) === 'ELF') return 'ELF 原生动态库 (.so)';
    if (
      (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xce && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe)
    ) {
      return 'Apple Mach-O 可执行二进制';
    }
    if (ascii4 === 'BOMS') return 'Apple Assets.car 编译资源包';
    if (bytes[0] === 0x02 && bytes[1] === 0x00) return 'Android resources.arsc 二进制资源表';
    if (bytes[0] === 0x30 && bytes[1] === 0x82) return 'DER / PKCS#7 数字证书签名';
  }
  return '二进制文件';
}

function formatHexDump(bytes: Uint8Array, maxBytes = 256): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, maxBytes));
  const lines: string[] = [];
  for (let i = 0; i < slice.length; i += 16) {
    const off = i.toString(16).padStart(4, '0');
    const hexParts: string[] = [];
    const asciiParts: string[] = [];
    for (let j = 0; j < 16; j += 1) {
      if (i + j < slice.length) {
        const b = slice[i + j];
        hexParts.push(b.toString(16).padStart(2, '0'));
        asciiParts.push(b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.');
      } else {
        hexParts.push('  ');
        asciiParts.push(' ');
      }
    }
    lines.push(`${off}  ${hexParts.slice(0, 8).join(' ')}  ${hexParts.slice(8).join(' ')}  |${asciiParts.join('')}|`);
  }
  return lines.join('\n');
}

function decodeEntryBytesToPreview(
  pkg: AppPackageParsedResult,
  entry: ZipEntryMeta,
  rawBytes: Uint8Array
): AppEntryPreview {
  const lower = entry.name.toLowerCase();

  // Images (with automatic CgBI PNG restoration for iOS)
  if (/\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(lower)) {
    const isPng = lower.endsWith('.png');
    const outBytes = isPng && pkg.platform === 'ios' ? normalizeApplePng(rawBytes) : rawBytes;
    const mime = getImageMimeFromName(entry.name);
    return {
      kind: 'image',
      dataUrl: `data:${mime};base64,${bytesToBase64(outBytes)}`,
      mimeType: mime,
      note: isPng && pkg.platform === 'ios' && outBytes !== rawBytes
        ? '已自动还原 iOS CgBI PNG 格式'
        : undefined,
    };
  }

  // Binary or XML Plist (.plist / .strings)
  if (lower.endsWith('.plist') || lower.endsWith('.strings')) {
    if (rawBytes.length >= 8 && rawBytes[0] === 0x62 && rawBytes[1] === 0x70) {
      try {
        const parsed = parsePlistBytes(rawBytes);
        return {
          kind: 'text',
          language: 'xml',
          text: parsed.xmlSource,
          truncated: false,
          note: '已从 bplist00 二进制格式解码为 XML',
        };
      } catch {
        // Fall through to text/binary check
      }
    }
  }

  // Android Binary XML (.xml)
  if (lower.endsWith('.xml') && rawBytes.length >= 8 && rawBytes[0] === 0x03 && rawBytes[1] === 0x00) {
    try {
      const parsed = parseAndroidBinaryXml(rawBytes, pkg.arscTable);
      return {
        kind: 'text',
        language: 'xml',
        text: parsed.xmlSource,
        truncated: false,
        note: '已从 Android Binary XML (AXML) 反编译',
      };
    } catch {
      // Fall through
    }
  }

  // Text-like files
  const isKnownText =
    /\.(xml|json|txt|md|yml|yaml|toml|ini|properties|mf|sf|pro|cfg|js|ts|css|html|strings|entitlements|gradle)$/i.test(
      lower
    );

  // Heuristic binary check (control bytes in first 512 bytes)
  let nonTextCount = 0;
  const checkLen = Math.min(rawBytes.length, 512);
  for (let i = 0; i < checkLen; i += 1) {
    const b = rawBytes[i];
    if (b === 0 || (b < 0x09 && b !== 0x0a && b !== 0x0d)) {
      nonTextCount += 1;
    }
  }
  const looksText = isKnownText || (checkLen > 0 && nonTextCount / checkLen < 0.05);

  if (looksText) {
    const MAX_PREVIEW_BYTES = 512 * 1024;
    const truncated = rawBytes.length > MAX_PREVIEW_BYTES;
    const text = utf8Decoder.decode(
      truncated ? rawBytes.subarray(0, MAX_PREVIEW_BYTES) : rawBytes
    );
    const language = lower.endsWith('.json')
      ? 'json'
      : lower.endsWith('.xml') || lower.endsWith('.plist') || lower.endsWith('.html')
        ? 'xml'
        : 'text';
    return {
      kind: 'text',
      language,
      text,
      truncated,
    };
  }

  return {
    kind: 'binary',
    magicLabel: detectBinaryMagicLabel(rawBytes),
    hexDump: formatHexDump(rawBytes, 256),
    size: rawBytes.length,
  };
}

/**
 * On-demand single-entry previewer for Source Mode's package file browser.
 * Automatically decodes bplist00, Android Binary XML (AXML), Apple CgBI PNGs,
 * plain text/JSON/XML files, and provides hex/magic inspection for binary payloads.
 */
export function readAppPackageEntryPreview(
  pkg: AppPackageParsedResult,
  entry: ZipEntryMeta
): AppEntryPreview {
  if (entry.name === pkg.manifestPath) {
    return {
      kind: 'text',
      language: 'xml',
      text: pkg.manifestSource,
      truncated: false,
      note: pkg.platform === 'ios' ? '已自动还原为标准 XML Plist' : '已由二进制 AXML 反编译为标准 XML',
    };
  }

  const rawBytes = extractZipEntry(pkg.archive, entry, 12 * 1024 * 1024);
  return decodeEntryBytesToPreview(pkg, entry, rawBytes);
}

/**
 * Async on-demand single-entry previewer supporting random-access disk/Blob sources.
 * For huge uncompressed binary entries (e.g. 100MB .so / .tflite), reads only the
 * first 256 bytes to display magic label & hex header instantly without loading the full payload.
 */
export async function readAppPackageEntryPreviewAsync(
  pkg: AppPackageParsedResult,
  entry: ZipEntryMeta
): Promise<AppEntryPreview> {
  if (entry.name === pkg.manifestPath) {
    return {
      kind: 'text',
      language: 'xml',
      text: pkg.manifestSource,
      truncated: false,
      note: pkg.platform === 'ios' ? '已自动还原为标准 XML Plist' : '已由二进制 AXML 反编译为标准 XML',
    };
  }

  const MAX_FULL_ENTRY_BYTES = 12 * 1024 * 1024;
  if (entry.uncompressedSize > MAX_FULL_ENTRY_BYTES) {
    const headBytes = await readZipEntryHeadBytesAsync(pkg.archive, entry, 256);
    if (headBytes && headBytes.length > 0) {
      return {
        kind: 'binary',
        magicLabel: detectBinaryMagicLabel(headBytes),
        hexDump: formatHexDump(headBytes, 256),
        size: entry.uncompressedSize,
      };
    }
    throw new Error(
      `条目体积过大（${(entry.uncompressedSize / (1024 * 1024)).toFixed(1)} MB），已跳过完整解压预览`
    );
  }

  const rawBytes = await extractZipEntryAsync(pkg.archive, entry, MAX_FULL_ENTRY_BYTES);
  return decodeEntryBytesToPreview(pkg, entry, rawBytes);
}

export function formatPackageBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function buildAppPackageMarkdownReport(pkg: AppPackageParsedResult): string {
  const lines: string[] = [
    `# ${pkg.appName} — ${pkg.platform === 'ios' ? 'iOS (.ipa)' : 'Android (.apk)'} 安装包解析报告`,
    '',
    '## 基本信息',
    '',
    '| 字段 | 内容 |',
    '| --- | --- |',
    `| 应用名称 | ${pkg.appName} |`,
    `| 平台类型 | ${pkg.platform === 'ios' ? 'iOS (.ipa)' : 'Android (.apk)'} |`,
    `| 版本号 (Version) | \`${pkg.versionName}\` |`,
    `| 构建号 (Build / Code) | \`${pkg.versionCode}\` |`,
    `| 包名 / Bundle ID | \`${pkg.bundleId}\` |`,
    `| 最低系统要求 | ${pkg.minOsVersion} |`,
    `| 目标系统 / SDK | ${pkg.targetOsVersion} |`,
    `| 安装包体积 | ${formatPackageBytes(pkg.fileSize)} |`,
    `| 包内条目总数 | ${pkg.entries.filter((e) => !e.isDirectory).length} 个文件 |`,
  ];

  if (pkg.abis.length > 0) {
    lines.push(`| 支持架构 | ${pkg.abis.join(', ')} |`);
  }
  for (const m of pkg.extraMeta) {
    lines.push(`| ${m.label} | ${m.value} |`);
  }

  if (pkg.permissions.length > 0) {
    lines.push('', `## 声明权限 (${pkg.permissions.length})`, '');
    for (const p of pkg.permissions) {
      lines.push(`- \`${p.key}\` — ${p.description}`);
    }
  }

  const largest = pkg.entries
    .filter((e) => !e.isDirectory)
    .sort((a, b) => b.uncompressedSize - a.uncompressedSize)
    .slice(0, 10);

  if (largest.length > 0) {
    lines.push('', '## 体积最大的前 10 个包内文件', '', '| 文件路径 | 原始大小 | 压缩后 |', '| --- | --- | --- |');
    for (const e of largest) {
      lines.push(
        `| \`${e.name}\` | ${formatPackageBytes(e.uncompressedSize)} | ${formatPackageBytes(e.compressedSize)} |`
      );
    }
  }

  return lines.join('\n');
}
