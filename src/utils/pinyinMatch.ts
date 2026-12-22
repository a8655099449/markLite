/**
 * Zero-dependency Mandarin Pinyin & Acronym matcher for MarkLite Super Launcher.
 * Uses V8 / Chromium's built-in `Intl.Collator('zh-Hans-CN')` (Unicode Pinyin order)
 * with a compact first-tone syllable boundary table + polyphone overrides + English
 * CamelCase/word-initial extraction so Chinese & English apps match effortlessly:
 *   - "wx" / "weixin" / "weix" -> "微信"
 *   - "xl" / "xlxz" / "xunlei" -> "迅雷下载"
 *   - "yjzs" / "yingjian" -> "硬件助手"
 *   - "wyy" / "wyyy" / "yinyue" -> "网易云音乐"
 *   - "hbx" -> "HBuilderX"
 *   - "wm" -> "WeMeeting"
 *   - "ml" -> "MarkLite"
 */

// Strictly monotonic boundary representatives (lowest collation char per syllable)
const RAW_SYLLABLE_BOUNDS: ReadonlyArray<readonly [string, string]> = [
  ['a', '阿'], ['ai', '哀'], ['an', '安'], ['ang', '肮'], ['ao', '凹'],
  ['ba', '八'], ['bai', '白'], ['ban', '扳'], ['bang', '邦'], ['bao', '包'],
  ['bei', '卑'], ['ben', '奔'], ['beng', '崩'], ['bi', '逼'], ['bian', '边'],
  ['biao', '标'], ['bie', '憋'], ['bin', '宾'], ['bing', '冰'], ['bo', '波'], ['bu', '卜'],
  ['ca', '擦'], ['cai', '猜'], ['can', '参'], ['cang', '仓'], ['cao', '操'],
  ['ce', '册'], ['cen', '岑'], ['ceng', '层'], ['cha', '叉'], ['chai', '拆'],
  ['chan', '搀'], ['chang', '昌'], ['chao', '超'], ['che', '车'], ['chen', '尘'],
  ['cheng', '撑'], ['chi', '吃'], ['chong', '充'], ['chou', '抽'], ['chu', '出'],
  ['chuai', '揣'], ['chuan', '川'], ['chuang', '窗'], ['chui', '吹'], ['chun', '春'],
  ['chuo', '戳'], ['ci', '疵'], ['cong', '匆'], ['cou', '凑'], ['cu', '粗'],
  ['cuan', '汆'], ['cui', '催'], ['cun', '村'], ['cuo', '搓'],
  ['da', '搭'], ['dai', '呆'], ['dan', '单'], ['dang', '当'], ['dao', '刀'],
  ['de', '德'], ['dei', '淂'], ['deng', '登'], ['di', '低'], ['dia', '嗲'],
  ['dian', '颠'], ['diao', '刁'], ['die', '爹'], ['ding', '丁'], ['diu', '丢'],
  ['dong', '东'], ['dou', '都'], ['du', '督'], ['duan', '端'], ['dui', '堆'],
  ['dun', '吨'], ['duo', '多'],
  ['e', '讹'], ['ei', '诶'], ['en', '恩'], ['er', '儿'],
  ['fa', '发'], ['fan', '帆'], ['fang', '方'], ['fei', '飞'], ['fen', '分'],
  ['feng', '风'], ['fo', '佛'], ['fou', '缶'], ['fu', '夫'],
  ['ga', '嘎'], ['gai', '该'], ['gan', '干'], ['gang', '刚'], ['gao', '高'],
  ['ge', '哥'], ['gei', '给'], ['gen', '根'], ['geng', '更'], ['gong', '工'],
  ['gou', '勾'], ['gu', '姑'], ['gua', '瓜'], ['guai', '乖'], ['guan', '关'],
  ['guang', '光'], ['gui', '归'], ['gun', '滚'], ['guo', '锅'],
  ['ha', '哈'], ['hai', '嗨'], ['han', '酣'], ['hang', '夯'], ['hao', '蒿'],
  ['he', '喝'], ['hei', '黑'], ['hen', '痕'], ['heng', '哼'], ['hong', '轰'],
  ['hou', '侯'], ['hu', '呼'], ['hua', '花'], ['huai', '怀'], ['huan', '欢'],
  ['huang', '荒'], ['hui', '灰'], ['hun', '昏'], ['huo', '豁'],
  ['ji', '几'], ['jia', '加'], ['jian', '尖'], ['jiang', '江'], ['jiao', '交'],
  ['jie', '阶'], ['jin', '今'], ['jing', '京'], ['jiong', '窘'], ['jiu', '究'],
  ['ju', '居'], ['juan', '捐'], ['jue', '决'], ['jun', '军'],
  ['ka', '咖'], ['kai', '开'], ['kan', '刊'], ['kang', '康'], ['kao', '考'],
  ['ke', '科'], ['ken', '肯'], ['keng', '坑'], ['kong', '空'], ['kou', '抠'],
  ['ku', '枯'], ['kua', '夸'], ['kuai', '快'], ['kuan', '宽'], ['kuang', '筐'],
  ['kui', '亏'], ['kun', '昆'], ['kuo', '扩'],
  ['la', '拉'], ['lai', '来'], ['lan', '兰'], ['lang', '郎'], ['lao', '捞'],
  ['le', '乐'], ['lei', '雷'], ['leng', '冷'], ['li', '离'], ['lia', '俩'],
  ['lian', '连'], ['liang', '良'], ['liao', '聊'], ['lie', '列'], ['lin', '林'],
  ['ling', '灵'], ['liu', '溜'], ['long', '龙'], ['lou', '楼'], ['lu', '路'],
  ['lv', '驴'], ['luan', '乱'], ['lue', '略'], ['lun', '轮'], ['luo', '罗'],
  ['ma', '妈'], ['mai', '埋'], ['man', '蛮'], ['mang', '忙'], ['mao', '猫'],
  ['me', '么'], ['mei', '没'], ['men', '门'], ['meng', '蒙'], ['mi', '迷'],
  ['mian', '棉'], ['miao', '苗'], ['mie', '灭'], ['min', '民'], ['ming', '明'],
  ['miu', '谬'], ['mo', '摸'], ['mou', '谋'], ['mu', '木'],
  ['na', '拿'], ['nai', '奶'], ['nan', '南'], ['nang', '囊'], ['nao', '挠'],
  ['ne', '呢'], ['nei', '内'], ['nen', '嫩'], ['neng', '能'], ['ni', '泥'],
  ['nian', '年'], ['niang', '娘'], ['niao', '鸟'], ['nie', '捏'], ['nin', '您'],
  ['ning', '宁'], ['niu', '牛'], ['nong', '农'], ['nu', '奴'], ['nv', '女'],
  ['nuan', '暖'], ['nue', '虐'], ['nuo', '挪'],
  ['o', '哦'], ['ou', '欧'],
  ['pa', '趴'], ['pai', '拍'], ['pan', '潘'], ['pang', '庞'], ['pao', '抛'],
  ['pei', '陪'], ['pen', '喷'], ['peng', '烹'], ['pi', '批'], ['pian', '偏'],
  ['piao', '飘'], ['pie', '撇'], ['pin', '拼'], ['ping', '平'], ['po', '坡'],
  ['pou', '剖'], ['pu', '扑'],
  ['qi', '七'], ['qia', '掐'], ['qian', '千'], ['qiang', '枪'], ['qiao', '敲'],
  ['qie', '切'], ['qin', '亲'], ['qing', '青'], ['qiong', '穷'], ['qiu', '秋'],
  ['qu', '区'], ['quan', '圈'], ['que', '缺'], ['qun', '群'],
  ['ran', '然'], ['rang', '嚷'], ['rao', '饶'], ['re', '热'], ['ren', '人'],
  ['reng', '扔'], ['ri', '日'], ['rong', '戎'], ['rou', '柔'], ['ru', '如'],
  ['ruan', '软'], ['rui', '瑞'], ['run', '润'], ['ruo', '若'],
  ['sa', '撒'], ['sai', '腮'], ['san', '三'], ['sang', '桑'], ['sao', '骚'],
  ['se', '色'], ['sen', '森'], ['seng', '僧'], ['sha', '沙'], ['shai', '筛'],
  ['shan', '山'], ['shang', '商'], ['shao', '烧'], ['she', '奢'], ['shei', '谁'],
  ['shen', '申'], ['sheng', '升'], ['shi', '诗'], ['shou', '收'], ['shu', '书'],
  ['shua', '刷'], ['shuai', '衰'], ['shuan', '栓'], ['shuang', '双'], ['shui', '水'],
  ['shun', '顺'], ['shuo', '说'], ['si', '丝'], ['song', '松'], ['sou', '搜'],
  ['su', '苏'], ['suan', '酸'], ['sui', '虽'], ['sun', '孙'], ['suo', '缩'],
  ['ta', '他'], ['tai', '胎'], ['tan', '摊'], ['tang', '汤'], ['tao', '掏'],
  ['te', '特'], ['teng', '疼'], ['ti', '梯'], ['tian', '天'], ['tiao', '挑'],
  ['tie', '贴'], ['ting', '听'], ['tong', '通'], ['tou', '偷'], ['tu', '突'],
  ['tuan', '湍'], ['tui', '推'], ['tun', '吞'], ['tuo', '拖'],
  ['wa', '挖'], ['wai', '歪'], ['wan', '弯'], ['wang', '汪'], ['wei', '微'],
  ['wen', '温'], ['weng', '翁'], ['wo', '窝'], ['wu', '屋'],
  ['xi', '西'], ['xia', '瞎'], ['xian', '先'], ['xiang', '香'], ['xiao', '消'],
  ['xie', '些'], ['xin', '新'], ['xing', '星'], ['xiong', '兄'], ['xiu', '修'],
  ['xu', '虚'], ['xuan', '宣'], ['xue', '靴'], ['xun', '勋'],
  ['ya', '丫'], ['yan', '烟'], ['yang', '央'], ['yao', '腰'], ['ye', '耶'],
  ['yi', '一'], ['yin', '音'], ['ying', '英'], ['yo', '哟'], ['yong', '拥'],
  ['you', '优'], ['yu', '淤'], ['yuan', '冤'], ['yue', '约'], ['yun', '晕'],
  ['za', '匝'], ['zai', '灾'], ['zan', '赞'], ['zang', '脏'], ['zao', '遭'],
  ['ze', '则'], ['zei', '贼'], ['zen', '怎'], ['zeng', '增'], ['zha', '渣'],
  ['zhai', '斋'], ['zhan', '占'], ['zhang', '张'], ['zhao', '招'], ['zhe', '遮'],
  ['zhen', '真'], ['zheng', '争'], ['zhi', '之'], ['zhong', '中'], ['zhou', '周'],
  ['zhu', '朱'], ['zhua', '抓'], ['zhuai', '拽'], ['zhuan', '专'], ['zhuang', '装'],
  ['zhui', '追'], ['zhun', '准'], ['zhuo', '桌'], ['zi', '资'], ['zong', '宗'],
  ['zou', '走'], ['zu', '租'], ['zuan', '钻'], ['zui', '嘴'], ['zun', '尊'], ['zuo', '作'],
];

const POLYPHONE_OVERRIDES: Readonly<Record<string, readonly string[]>> = {
  '乐': ['yue', 'le'],
  '行': ['xing', 'hang'],
  '重': ['chong', 'zhong'],
  '长': ['chang', 'zhang'],
  '调': ['diao', 'tiao'],
  '传': ['chuan', 'zhuan'],
  '载': ['zai'],
  '单': ['dan', 'shan'],
  '和': ['he', 'huo'],
  '校': ['xiao', 'jiao'],
  '解': ['jie', 'xie'],
  '藏': ['cang', 'zang'],
  '数': ['shu'],
  '系': ['xi', 'ji'],
  '率': ['lv', 'lu', 'shuai'],
  '绿': ['lv', 'lu'],
  '略': ['lue', 'lve'],
  '滤': ['lv', 'lu'],
  '旅': ['lv', 'lu'],
  '女': ['nv', 'nu'],
  '佛': ['fo', 'fu'],
  '否': ['fou', 'pi'],
  '得': ['de', 'dei'],
  '小': ['xiao'],
  '词': ['ci'],
  '绒': ['rong'],
  '查': ['cha'],
  '便': ['bian'],
  '奇': ['qi'],
  '度': ['du'],
  '卡': ['ka', 'qia'],
  '屏': ['ping'],
  '录': ['lu'],
  '参': ['can', 'cen'],
  '差': ['cha', 'ci'],
  '阿': ['a'],
  '说': ['shuo'],
  '秘': ['mi', 'bi'],
};

let collatorInstance: Intl.Collator | null | undefined;
let sortedBoundsCache: Array<{ py: string; ch: string }> | null = null;
const charPinyinCache = new Map<string, readonly string[]>();

function getZhCollator(): Intl.Collator | null {
  if (collatorInstance !== undefined) return collatorInstance;
  try {
    const col = new Intl.Collator('zh-Hans-CN');
    // Quick sanity check that CJK pinyin collation is active in this runtime
    if (col.compare('阿', '八') < 0 && col.compare('微', '信') < 0) {
      collatorInstance = col;
    } else {
      collatorInstance = null;
    }
  } catch {
    collatorInstance = null;
  }
  return collatorInstance;
}

function getSortedBounds(col: Intl.Collator): Array<{ py: string; ch: string }> {
  if (sortedBoundsCache) return sortedBoundsCache;
  const list = RAW_SYLLABLE_BOUNDS.map(([py, ch]) => ({ py, ch }));
  list.sort((a, b) => col.compare(a.ch, b.ch));
  sortedBoundsCache = list;
  return list;
}

function isCjkChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 0x4e00 && code <= 0x9fff;
}

/**
 * Returns one or more lowercase Pinyin syllables for a single CJK ideograph.
 */
export function getCharPinyinSyllables(ch: string): readonly string[] {
  const cached = charPinyinCache.get(ch);
  if (cached) return cached;

  const override = POLYPHONE_OVERRIDES[ch];
  if (override) {
    charPinyinCache.set(ch, override);
    return override;
  }

  if (!isCjkChar(ch)) {
    const empty: readonly string[] = [];
    charPinyinCache.set(ch, empty);
    return empty;
  }

  const col = getZhCollator();
  if (!col) {
    const empty: readonly string[] = [];
    charPinyinCache.set(ch, empty);
    return empty;
  }

  const bounds = getSortedBounds(col);
  if (col.compare(ch, bounds[0].ch) < 0) {
    const empty: readonly string[] = [];
    charPinyinCache.set(ch, empty);
    return empty;
  }

  let lo = 0;
  let hi = bounds.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (col.compare(ch, bounds[mid].ch) >= 0) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const py = bounds[ans].py;
  const result = py === 'lv' ? ['lv', 'lu'] : py === 'nv' ? ['nv', 'nu'] : [py];
  charPinyinCache.set(ch, result);
  return result;
}

interface TextUnit {
  raw: string;
  /** Candidate lowercase readings for this unit (full syllable or ASCII char) */
  readings: readonly string[];
  /** Whether this unit starts a word/syllable boundary (CJK char, CamelCase upper, or post-separator) */
  isWordStart: boolean;
}

const unitCache = new Map<string, TextUnit[]>();

function tokenizeForPinyin(text: string): TextUnit[] {
  const cached = unitCache.get(text);
  if (cached) return cached;

  const units: TextUnit[] = [];
  let prevWasSep = true;
  let prevWasLower = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (/[\s\-_./\\()[\]{}:]+/.test(ch)) {
      prevWasSep = true;
      prevWasLower = false;
      continue;
    }

    if (isCjkChar(ch)) {
      const pys = getCharPinyinSyllables(ch);
      const readings = pys.length > 0 ? [ch, ...pys] : [ch];
      units.push({
        raw: ch,
        readings,
        isWordStart: true,
      });
      prevWasSep = false;
      prevWasLower = false;
      continue;
    }

    const lower = ch.toLowerCase();
    const isUpper = ch >= 'A' && ch <= 'Z';
    const isDigit = ch >= '0' && ch <= '9';
    const nextChar = i + 1 < text.length ? text[i + 1] : '';
    const nextIsLower = nextChar >= 'a' && nextChar <= 'z';
    const isCamelBoundary = isUpper && (prevWasLower || nextIsLower);

    units.push({
      raw: lower,
      readings: [lower],
      isWordStart: prevWasSep || isCamelBoundary || (isDigit && prevWasSep),
    });

    prevWasSep = false;
    prevWasLower = ch >= 'a' && ch <= 'z';
  }

  if (unitCache.size > 800) {
    unitCache.clear();
  }
  unitCache.set(text, units);
  return units;
}

/**
 * Matches a query against a tokenized string using syllable/prefix DP:
 * each unit can consume:
 *  - nothing (if skipping between matched tokens, allowed with small penalty)
 *  - 1..k prefix characters of any of its readings (so "xunl" matches "xun"+"l(ei)",
 *    "wx" matches "w(ei)"+"x(in)", "yjzs" matches "y(ing)+j(ian)+z(hu)+s(hou)",
 *    "xunlei" matches "xun"+"lei", and "wx开" matches "w"+"x"+"开").
 */
function scorePinyinDp(units: readonly TextUnit[], cleanQuery: string): number {
  const n = units.length;
  const m = cleanQuery.length;
  if (m === 0) return 1;
  if (n === 0) return 0;

  // Try matching starting from each unit index `startIdx` for contiguous syllable match
  let bestScore = 0;

  for (let startIdx = 0; startIdx < n; startIdx += 1) {
    // Only start a contiguous syllable match on a word/CJK boundary (or index 0)
    if (startIdx > 0 && !units[startIdx].isWordStart) continue;

    // DFS with memoization over (unitIdx, queryPos)
    const memo = new Map<number, number>();
    const dfs = (uIdx: number, qPos: number, matchedUnits: number): number => {
      if (qPos === m) {
        // Contiguous match bonus + earlier start bonus
        const startBonus = startIdx === 0 ? 28 : Math.max(0, 16 - startIdx * 2);
        return 72 + startBonus + Math.min(20, matchedUnits * 3);
      }
      if (uIdx >= n) return 0;

      const key = (uIdx << 10) | qPos;
      const hit = memo.get(key);
      if (hit !== undefined) return hit;

      let best = 0;
      const unit = units[uIdx];
      const remaining = m - qPos;

      for (const reading of unit.readings) {
        if (!reading) continue;
        // Full reading match
        if (reading.length <= remaining && cleanQuery.startsWith(reading, qPos)) {
          const score = dfs(uIdx + 1, qPos + reading.length, matchedUnits + 1);
          if (score > best) best = score + 4;
        }
        // Prefix of reading match (only allowed when consuming a CJK syllable prefix:
        // either at the very end of the query, or single initial letter for acronym matching!)
        if (reading.length > 1) {
          // 1-letter initial match (e.g. "w" for "wei" in "wx")
          if (cleanQuery[qPos] === reading[0]) {
            const score = dfs(uIdx + 1, qPos + 1, matchedUnits + 1);
            if (score > best) best = score;
          }
          // Partial prefix at end of query (e.g. "weix" -> "wei" + "x", or "xunle" -> "xun" + "le")
          const maxPref = Math.min(reading.length - 1, remaining);
          for (let plen = 2; plen <= maxPref; plen += 1) {
            if (qPos + plen === m && cleanQuery.startsWith(reading.slice(0, plen), qPos)) {
              const score = dfs(uIdx + 1, qPos + plen, matchedUnits + 1);
              if (score > best) best = score + 2;
            }
          }
        }
      }

      memo.set(key, best);
      return best;
    };

    const s = dfs(startIdx, 0, 0);
    if (s > bestScore) bestScore = s;
  }

  if (bestScore > 0) return bestScore;

  // Acronym subsequence match over word-starts (e.g. "hbx" -> HBuilderX, "wm" -> WeMeeting, "ss" -> Snow Shot)
  const wordStarts = units.filter((u) => u.isWordStart);
  if (wordStarts.length >= m) {
    let qi = 0;
    let firstHit = -1;
    for (let i = 0; i < wordStarts.length && qi < m; i += 1) {
      const target = cleanQuery[qi];
      if (wordStarts[i].readings.some((r) => r.startsWith(target))) {
        if (firstHit === -1) firstHit = i;
        qi += 1;
      }
    }
    if (qi === m) {
      return 64 + (firstHit === 0 ? 18 : Math.max(0, 10 - firstHit * 2));
    }
  }

  // Fallback loose subsequence match on raw text
  const rawJoined = units.map((u) => u.raw).join('');
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let i = 0; i < rawJoined.length && qi < m; i += 1) {
    if (rawJoined[i] === cleanQuery[qi]) {
      qi += 1;
      streak += 1;
      score += 4 + streak * 2;
    } else {
      streak = 0;
    }
  }
  return qi === m ? Math.min(55, score) : 0;
}

/**
 * Computes a relevance score (> 0 means match) for an app/file/command name
 * supporting exact text, substring, Mandarin full Pinyin, Pinyin initials,
 * mixed syllable prefixes, and English CamelCase/word acronyms.
 */
export function scorePinyinMatch(text: string, query: string): number {
  const cleanQuery = query.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleanQuery) return 1;

  const lowerText = text.toLowerCase();
  const compactText = lowerText.replace(/\s+/g, '');

  // Exact match
  if (lowerText === query.trim().toLowerCase() || compactText === cleanQuery) {
    return 150;
  }

  // Direct prefix / substring match on original text
  const exactIdx = lowerText.indexOf(query.trim().toLowerCase());
  if (exactIdx !== -1) {
    return exactIdx === 0 ? 130 : 108 - Math.min(30, exactIdx * 2);
  }
  const compactIdx = compactText.indexOf(cleanQuery);
  if (compactIdx !== -1) {
    return compactIdx === 0 ? 124 : 102 - Math.min(30, compactIdx * 2);
  }

  // Pinyin + acronym DP match
  const units = tokenizeForPinyin(text);
  return scorePinyinDp(units, cleanQuery);
}
