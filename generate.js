// variation selector（U+FE00-FE0F）について:
// 以前は JSON.parse 対策として除去していたが、絵文字 (例: 1️⃣ = '1' + U+FE0F + U+20E3) が
// 壊れるため廃止。Node.js の JSON.parse は U+FE0F を問題なくパースできる。
function clean(str) {
  return str; // 互換性のため関数自体は残す(no-op)
}

const fs   = require('fs');
const path = require('path');

// Phase APP-DETAILS-VISUAL-ENHANCEMENT-IMPLEMENTATION-B-1:
// screenshots[]のalt/captionはapps-data.jsonから来るテキストをHTML属性/本文へ
// そのまま埋め込むため、将来の編集ミス(&/<>/引用符を含む文章)でHTMLを壊さない
// よう最低限エスケープする。既存のapp.title等は元々エスケープしていないが、
// それらを変更するのは本Phaseの範囲外(Approved Diff Scope: generate.jsの
// screenshots[]関連ロジックのみ)。
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// screenshots[].fileの安全性チェック(Design Contract §4.2・§6.5-4)。
// 単純な文字列prefix判定だけに頼らず、path.normalize()で実際に解決される
// パスを計算し、それが許可ディレクトリ(assets/mockups/)の内側に収まって
// いることを確認する。"assets/mockups/../../etc/passwd" のような
// 文字列上はprefix一致するが実際には脱出するパスも拒否する。
// 絶対パス・URLスキーム(http://, data: 等)・バックスラッシュも拒否する。
const SCREENSHOT_ALLOWED_DIR = 'assets/mockups/';
function isSafeScreenshotPath(rawFile) {
  if (typeof rawFile !== 'string' || rawFile.length === 0) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawFile)) return false; // http:, data:, file: 等のURLスキーム
  if (rawFile.includes('\\')) return false; // Windows区切り・混入対策
  if (path.posix.isAbsolute(rawFile) || /^[a-zA-Z]:/.test(rawFile)) return false; // 絶対パス
  const normalized = path.posix.normalize(rawFile);
  if (!normalized.startsWith(SCREENSHOT_ALLOWED_DIR)) return false; // 正規化後も許可ディレクトリ配下か
  if (normalized.includes('..')) return false; // 正規化後も".."が残る(あり得ないが二重防御)
  return true;
}

// app.screenshots(任意フィールド)を検証・フィルタし、安全に表示してよい
// {file, alt, caption} の配列だけを返す(Design Contract §4.2/§6.5)。
// rawShotsInputが配列でない(未設定を含む)場合は常に空配列を返す。
// 単体テスト容易性のため、generateDetailHTML() 本体から分離した純粋関数とする。
function filterValidScreenshots(appId, rawShotsInput) {
  const rawShots = Array.isArray(rawShotsInput) ? rawShotsInput : [];
  const seenShotFiles = new Set();
  const validShots = [];
  rawShots.forEach(s => {
    if (!s || typeof s !== 'object') return;
    const { file, alt, caption } = s;
    if (typeof file !== 'string' || typeof alt !== 'string' || typeof caption !== 'string') {
      console.warn(`⚠ screenshot entry missing file/alt/caption, skipped (${appId}):`, s);
      return;
    }
    if (alt.length === 0 || caption.length === 0) {
      console.warn(`⚠ screenshot entry has empty alt/caption, skipped (${appId}): ${file}`);
      return;
    }
    if (!isSafeScreenshotPath(file)) {
      console.warn(`⚠ screenshot entry has unsafe file path, skipped (${appId}): ${file}`);
      return;
    }
    if (seenShotFiles.has(file)) {
      console.warn(`⚠ duplicate screenshot file, skipped (${appId}): ${file}`);
      return;
    }
    if (!fs.existsSync(`./${file}`)) {
      console.warn(`⚠ screenshot file not found, skipped (${appId}): ${file}`);
      return;
    }
    seenShotFiles.add(file);
    validShots.push({ file, alt, caption });
  });
  return validShots;
}

const rawJson = fs.readFileSync('./apps-data.json', 'utf-8');
const apps   = JSON.parse(rawJson);
const outDir = './app-details';
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);

// ============================================================
//  ★★ カテゴリ正本マップ（変更厳禁・ユーザー指定）★★
//  apps-data.json で category が違っていても、ここの値で強制的に上書きする。
//  新しいアプリを追加したら、ここにも id を追加すること。
//  ここに無い id はそのまま apps-data.json の category を使う。
// ============================================================
const CATEGORY_TRUTH = {
  // 学習アプリ
  'hiragana-learn':  '学習アプリ',
  'katakana-app':    '学習アプリ',
  'nazori-app':      '学習アプリ',

  'shiritori2':      '学習アプリ',
  'okane-app':       '学習アプリ',
  'register-app':    '学習アプリ',
  'tokei-app':       '学習アプリ',
  'timetable-app':   '学習アプリ',
  'yomikaki-app':    '学習アプリ',
  'bosai-app':       '学習アプリ',
  'directions-app':  '学習アプリ',
  'suji-manabou':      '学習アプリ',
  // 認知支援
  'matching-app':    '認知支援',
  'sugoroku-app':    '認知支援',
  'cup_game':        '認知支援',
  'janken-app':      '認知支援',
  // 自立活動
  'tyushi':          '自立活動',
  'kimochi-board':   '自立活動',
  'schedule-app':    '自立活動',
  'sst-app':         '自立活動',
  'kyou-no-kiroku':      '自立活動',
  'scratch-app':      '自立活動',
  'gaze-keyboard':      '自立活動',
  'mogura-tataki':      '自立活動',
  'cashless-app':       '自立活動',
  // 創作表現
  'drawing-app':     '創作表現',
  'slideshow-sakusei':'創作表現',
};

// apps-data.json のカテゴリと正本がズレていたら、警告を出して正本で強制上書き
let __corrected = 0;
for (const app of apps) {
  const truth = CATEGORY_TRUTH[app.id];
  if (truth && app.category !== truth) {
    console.log(`⚠️  カテゴリ自動補正: ${app.title} (${app.id})  ${app.category} → ${truth}`);
    app.category = truth;
    __corrected++;
  }
}
if (__corrected > 0) {
  console.log(`(${__corrected}件のカテゴリを正本に補正しました)\n`);
  // apps-data.json も書き戻して、次回以降の差異を防ぐ
  fs.writeFileSync('./apps-data.json', JSON.stringify(apps, null, 2), 'utf-8');
  console.log('✅ apps-data.json も正本に合わせて更新しました\n');
}

// ============================================================
//  ★★ おすすめ・新着フラグの正本管理 ★★
//  ・RECOMMEND_IDS に登録したアプリは「⭐ おすすめ」タブに表示される
//  ・NEW_IDS に登録したアプリは「🆕 新着」タブに表示される
//  ・apps-data.json 側で isRecommend/isNew が指定されていればそちらも有効
//  ・空にならないよう、未指定の場合は最後の N 件を自動的に新着扱いにする
// ============================================================
const RECOMMEND_IDS = new Set([
  'hiragana-learn',    // ひらがな
  'tokei-app',         // とけい
  'schedule-app',      // スケジュール
  'matching-app',      // マッチング
  'sst-app',           // SST
  'kimochi-board',     // コミュニケーションボード
]);

const NEW_IDS = new Set([
  'directions-app',    // 最新追加分
  'slideshow-sakusei', // 直近追加
  'bosai-app',         // 直近追加
  'suji-manabou',    // 最新追加
  'kyou-no-kiroku',    // 最新追加
  'scratch-app',    // 最新追加
  'gaze-keyboard',    // 最新追加
  'mogura-tataki',    // 最新追加
]);

// フラグを各appに反映(apps-data.jsonで明示指定された値は維持)
for (const app of apps) {
  if (RECOMMEND_IDS.has(app.id) && app.isRecommend !== false) app.isRecommend = true;
  if (NEW_IDS.has(app.id) && app.isNew !== false) app.isNew = true;
}

// 念のため、おすすめ/新着が0件にならないかチェック
const recommendCount = apps.filter(a => a.isRecommend).length;
const newCount       = apps.filter(a => a.isNew).length;
if (recommendCount === 0) {
  console.log('⚠️  おすすめが0件です。最初の3件を自動的におすすめに設定します');
  apps.slice(0, 3).forEach(a => a.isRecommend = true);
}
if (newCount === 0) {
  console.log('⚠️  新着が0件です。末尾3件を自動的に新着に設定します');
  apps.slice(-3).forEach(a => a.isNew = true);
}
console.log(`📌 おすすめ: ${apps.filter(a => a.isRecommend).length}件, 新着: ${apps.filter(a => a.isNew).length}件\n`);


// ============================================================
//  1. app-details/XXX-detail.html を生成（既存機能）
// ============================================================
// MINNA-DE-KAKERU-NIJI-LISTING-1: アプリ本体が外部サイトにある教材(apps-data.json の externalUrl)。
// 「アプリをひらく」の行き先を externalUrl にし、新しいタブ・noopener・外部サイトであることが分かる
// 読み上げラベルを付ける。externalUrl を持たない教材は従来どおり(href・属性とも1文字も変えない)。
function appLaunchLink(app, relPrefix) {
  if (!app.externalUrl) return { href: `${relPrefix}${app.filename}.html`, attrs: '' };
  if (!/^https:\/\/[^\s"'<>]+$/.test(app.externalUrl)) {
    throw new Error(`apps-data.json: ${app.id} の externalUrl が https:// で始まる URL ではありません: ${app.externalUrl}`);
  }
  const host = new URL(app.externalUrl).host;
  return {
    href: app.externalUrl,
    attrs: ` target="_blank" rel="noopener" aria-label="アプリをひらく（外部サイト「${host}」を新しいタブで開きます）"`,
  };
}

function generateDetailHTML(app) {
  // どのまなパステルパレット: iconColorの「色相」だけを使い、白文字が読める濃さと
  // 淡いグラデーション用の薄さの2トーンを生成する(index.html/app-intro.htmlと同じ考え方)
  const _hue = hexToHue(app.iconColor || '#5B3FD4');
  const pastelPrimary = hslToHex(_hue, 0.55, 0.42); // 白文字ボタン・バッジ用
  const pastelLight   = hslToHex(_hue, 0.62, 0.86); // グラデーション・淡色用

  const featuresHTML = app.features.map(f => `
      <div class="feature-item">
        <span class="fi-icon">${f.icon}</span>
        <span class="fi-text"><strong>${f.title}</strong><br>${f.desc}</span>
      </div>`).join('');

  const stepsHTML = app.steps.map((s, i) => `
      <div class="step">
        <div class="step-num">${i + 1}</div>
        <div class="step-body">
          <div class="step-label">${s.label}</div>
          <div class="step-desc">${s.desc}</div>
        </div>
      </div>`).join('');

  const a11yHTML   = app.a11y.map(a  => `<span class="a11y-badge">${a}</span>`).join('');
  const badgesHTML = app.badges.map(b => `<span class="tag green">${b}</span>`).join('');
  // Phase PWA-GUIDE-2: apps-data.jsonのisOfflineReadyのみをSource of Truthとする
  const offlineTagHTML = app.isOfflineReady ? '<span class="tag green">📴 オフライン対応</span>' : '';
  // Phase RECORD-NAV-1: LEARNING_RECORD_FOUNDATION_APPS(既存Source of Truth)のみ、
  // 主導線(アプリをひらく)より後ろの補助位置に小さくリンクを添える。
  // ?app=<id>によるinitial filterはlearning-records.html側では安全に実装できるが、
  // offline時のcaches.match()がquery string込みの完全一致であるため(ignoreSearch
  // 未指定)、Pilot(janken/tokei)からのoffline遷移がofflineFallbackへ落ちることを
  // 実機確認した。service-worker.js変更は本Phaseのscope外のため、queryなしの
  // 単純導線のみ採用する(RECORD-NAV-2 backlog候補、19章参照)。
  const recordNavLinkHTML = LEARNING_RECORD_FOUNDATION_APPS.has(app.filename)
    ? '<br>\n    <a href="../learning-records.html" class="back-link">📊 この教材の学習のきろくを見る</a>'
    : '';

  const relatedLinks = (app.relatedAppLinks || []).map(({ id, context }) => {
    const target = apps.find(candidate => candidate.id === id);
    if (!target || target.id === app.id || !context) {
      throw new Error(`関連教材の設定が不正です: ${app.id} -> ${id}`);
    }
    return `<li><a href="${target.filename}-detail.html"><strong>${target.title}</strong><span>${context}</span></a></li>`;
  });
  const relatedHTML = relatedLinks.length ? `<section class="card" aria-labelledby="related-apps-title">
    <h2 class="card-title" id="related-apps-title">あわせて使える教材</h2>
    <ul class="related-apps">${relatedLinks.join('')}</ul>
  </section>` : '';

  const softwareHTML = app.software ? `
  <div class="software-alert">
    <div class="software-alert-title">
      <span class="sw-icon">⚠️</span>
      このアプリの使用に必要なソフトウェア<br>（視線入力を使用する場合）
    </div>
    <ul class="software-alert-list">
      ${app.software.items.map(item => {
        const [name, ...rest] = item.split('（');
        const desc = rest.length ? '（' + rest.join('（') : '';
        return `<li><span class="sw-dot"></span><span><strong>${name}</strong>${desc}</span></li>`;
      }).join('')}
    </ul>
    <hr class="software-alert-divider">
    <div class="software-alert-note">${app.software.note}</div>
  </div>` : '';

  // ============================================================
  //  SEO情報を自動生成
  // ============================================================
  const SITE_BASE_URL = 'https://donomana.jp';
  const SITE_NAME = 'どのまな';

  // 共通のSEOキーワード(全アプリ共通)
  const commonKeywords = ['特別支援教育', 'ICT教材', '無料教材', '特別支援学校', '特別支援学級', 'デジタル教材', 'ブラウザ教材', 'インストール不要'];
  // アプリ固有のキーワードを badges / a11y から抽出
  const appKeywords = [];
  // スイッチ・視線入力対応の判定
  const hasSwitch = (app.badges || []).some(b => b.includes('スイッチ')) || (app.a11y || []).some(a => a.includes('スイッチ'));
  const hasGaze = (app.a11y || []).some(a => a.includes('視線'));
  if (hasSwitch) appKeywords.push('スイッチスキャン対応', 'スイッチ教材');
  if (hasGaze) appKeywords.push('視線入力対応', '視線入力アプリ');
  // カテゴリベースのキーワード
  if (app.category === '自立活動') appKeywords.push('自立活動', '自立活動 ICT');
  if (app.category === '認知支援') appKeywords.push('認知支援', '療育');
  if (app.category === '創作表現') appKeywords.push('創作表現', '表現活動');
  if (app.category === '学習アプリ') appKeywords.push('学習アプリ', '個別学習');
  // tags_display から抽出
  if (app.tags_display) {
    app.tags_display.split(/[・,、\/]/).forEach(t => {
      const tag = t.trim();
      if (tag && tag.length >= 2) appKeywords.push(tag);
    });
  }
  // apps-data.json に seoKeywords が定義されていれば最優先で先頭に入れる(併用方式)
  // ・文字列(カンマ/読点区切り)でも配列でも受け付ける
  const manualKeywords = [];
  if (app.seoKeywords) {
    const rawList = Array.isArray(app.seoKeywords)
      ? app.seoKeywords
      : String(app.seoKeywords).split(/[,、]/);
    rawList.forEach(k => {
      const kw = k.trim();
      if (kw) manualKeywords.push(kw);
    });
  }
  // 手動キーワードを先頭に、その後に自動抽出・共通キーワードを続ける(重複は自動排除)
  const allKeywords = [...new Set([...manualKeywords, ...appKeywords, ...commonKeywords])].join(', ');

  // SEO最適化したタイトル(複合キーワード化)
  // app.category が「学習アプリ」のように「アプリ」を含む場合は重複させない
  const categoryLabel = app.category.endsWith('アプリ') ? app.category : `${app.category}アプリ`;
  const accessibilitySuffix = hasSwitch && hasGaze
    ? '|スイッチ・視線入力対応'
    : hasSwitch
      ? '|スイッチスキャン対応'
      : hasGaze
        ? '|視線入力対応'
        : '';
  const seoSuffix = `${categoryLabel}(特別支援教育・無料)${accessibilitySuffix}`;
  // apps-data.json に seoTitle が登録されていればそれを優先する(検索語に最適化した手動タイトル)
  const autoTitle = `${app.title}｜${seoSuffix} - ${SITE_NAME}`;
  const seoTitle = app.seoTitle
    ? (app.seoTitle.includes(SITE_NAME) ? app.seoTitle : `${app.seoTitle} - ${SITE_NAME}`)
    : autoTitle;

  // ディスクリプション(120〜160字目安)
  // apps-data.json に seoDescription があればそれを優先する(検索意図に最適化した手動文)
  const cleanSummary = app.summary.replace(/\s+/g, '').slice(0, 100);
  const autoDescription = `${cleanSummary} 現役の特別支援学校教員が開発した無料のICT教材。${app.category}向け。インストール不要、ブラウザでそのまま使えます。${hasSwitch ? 'スイッチスキャン対応。' : ''}${hasGaze ? '視線入力対応。' : ''}`;
  const seoDescription = app.seoDescription || autoDescription;

  // canonical URL
  const canonicalUrl = `${SITE_BASE_URL}/app-details/${app.filename}-detail.html`;
  // アプリ本体のURL
  const appUrl = `${SITE_BASE_URL}/${app.filename}.html`;

  // スイッチ・視線入力対応アプリには、ガイドページへの誘導バナーを表示
  const guideBannerHTML = (hasSwitch || hasGaze) ? `
  <a href="../switch-gaze-guide.html" class="guide-banner">
    <span class="guide-banner-icon">🔘👁</span>
    <span class="guide-banner-body">
      <span class="guide-banner-title">スイッチ・視線入力をお使いの方へ</span>
      <span class="guide-banner-sub">このアプリを含む、スイッチ教材・視線入力アプリの選び方と使い方を用途別にまとめたガイドがあります。</span>
    </span>
    <span class="guide-banner-arrow">→</span>
  </a>` : '';

  // OGP画像(og:image / twitter:image)
  //  ・apps-data.json に ogImage(相対パス or フルURL)が指定されていれば優先
  //  ・無ければサイト共通のデフォルト画像を使う(要: /ogp.png を用意)
  const DEFAULT_OG_IMAGE = `${SITE_BASE_URL}/ogp.png`;
  // tools/make-mockups.py で生成した実画面モックアップ(存在すればOGPと詳細ページに自動採用)
  const mockupPath = `assets/mockups/${app.id}.png`;
  const hasMockup = fs.existsSync(`./${mockupPath}`);
  const ogImageUrl = app.ogImage
    ? (app.ogImage.startsWith('http') ? app.ogImage : `${SITE_BASE_URL}/${app.ogImage.replace(/^\/+/, '')}`)
    : (hasMockup ? `${SITE_BASE_URL}/${mockupPath}` : DEFAULT_OG_IMAGE);
  const mockupHTML = hasMockup ? `
  <img class="hero-mockup" src="../${mockupPath}" alt="${app.title}の画面イメージ(パソコンとスマートフォンでの表示)" width="1200" height="630" loading="lazy">` : '';

  // Phase APP-DETAILS-VISUAL-ENHANCEMENT-IMPLEMENTATION-B-1(Design Contract §4.2/§6.3/§6.5):
  // apps-data.jsonの任意フィールドapp.screenshots[]を検証・フィルタする。
  // app.screenshotsが配列でない(未設定の既存37アプリを含む)場合はvalidShotsが
  // 空配列になり、以下のgalleryHTML/galleryCSSは必ず''になる
  // → 既存アプリの生成結果は1バイトも変わらない(§6.5-1・§6.5-10)。
  const validShots = filterValidScreenshots(app.id, app.screenshots);

  const galleryHTML = validShots.length > 0 ? `
  <div class="hero-gallery">${validShots.map((s, i) => `
    <figure class="hero-shot">
      <img class="hero-mockup" src="../${s.file}" alt="${escapeHtml(s.alt)}" width="1200" height="630" loading="${i === 0 ? 'eager' : 'lazy'}">
      <figcaption class="hero-shot-caption">${escapeHtml(s.caption)}</figcaption>
    </figure>`).join('')}
  </div>` : '';

  // screenshots[]が有効な場合のみ、hero-gallery用CSSを注入する(Design Contract §6.3)。
  // screenshots[]未使用時(既存37アプリ全て)はこの変数が''のままなので、
  // <style>ブロックに1バイトも追加されない。
  const galleryCSS = validShots.length > 0 ? `
  .hero-gallery{display:flex;flex-direction:column;gap:24px;margin-top:32px;}
  .hero-shot{margin:0;display:flex;flex-direction:column;gap:10px;align-items:center;}
  .hero-shot .hero-mockup{margin:0;}
  .hero-shot-caption{font-size:13px;color:var(--c-muted);text-align:center;max-width:min(780px,94%);}` : '';

  // og:image/twitter:image/構造化データ用の最終URL。明示app.ogImage > screenshots[0] >
  // 既存hasMockup判定 > デフォルト、という既存優先順位(Design Contract §4.2・§12)を保つ。
  // app.ogImageが明示されている既存アプリは影響を受けない(ogImageUrlと同じ値のまま)。
  const finalOgImageUrl = (!app.ogImage && validShots.length > 0)
    ? `${SITE_BASE_URL}/${validShots[0].file}`
    : ogImageUrl;

  // 教材の学習分野(教育メタデータ用)。tags_display / category から簡易生成
  const learningResourceTypeMap = {
    '学習アプリ': '練習・ドリル型学習アプリ',
    '認知支援': '認知トレーニングアプリ',
    '自立活動': '自立活動支援アプリ',
    '創作表現': '創作・表現活動アプリ',
  };
  const learningResourceType = learningResourceTypeMap[app.category] || '教育用ICTアプリ';
  const teachesText = (app.tags_display || app.category || '').split(/[・,、\/]/).map(s => s.trim()).filter(Boolean).slice(0, 5).join('、');

  // JSON-LD 構造化データ
  // ・@type を配列にして SoftwareApplication と LearningResource の両方の
  //   プロパティを1つのエンティティとして表現(schema.orgはマルチタイプ表現をサポート)
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": ["SoftwareApplication", "LearningResource"],
    "name": app.title,
    "description": cleanSummary,
    "url": canonicalUrl,
    "image": finalOgImageUrl,
    "applicationCategory": "EducationalApplication",
    "applicationSubCategory": app.category,
    "operatingSystem": "Web Browser",
    "browserRequirements": "Requires JavaScript. Modern browser (Chrome, Edge, Safari)",
    "offers": {
      "@type": "Offer",
      "price": "0",
      "priceCurrency": "JPY"
    },
    "inLanguage": "ja",
    "isAccessibleForFree": true,
    // ── LearningResource としてのメタデータ ──
    "learningResourceType": learningResourceType,
    "educationalUse": "instruction",
    "educationalLevel": "初等教育・特別支援教育",
    "teaches": teachesText,
    "author": {
      "@type": "Person",
      "jobTitle": ["特別支援学校教員", "元総合教育センター研究員"],
      "description": "現役の特別支援学校教員。日々の教育実践と研究をもとに、子どもたちのためのICTデジタル教材を開発・公開しています。"
    },
    "audience": [
      { "@type": "EducationalAudience", "educationalRole": "teacher" },
      { "@type": "EducationalAudience", "educationalRole": "student" }
    ],
    "isPartOf": {
      "@type": "WebSite",
      "name": SITE_NAME,
      "url": `${SITE_BASE_URL}/`
    },
    "breadcrumb": {
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "トップ", "item": `${SITE_BASE_URL}/` },
        { "@type": "ListItem", "position": 2, "name": "アプリ一覧", "item": `${SITE_BASE_URL}/app-intro.html` },
        { "@type": "ListItem", "position": 3, "name": app.title, "item": canonicalUrl }
      ]
    }
  };
  const jsonLdHTML = `<script type="application/ld+json">\n${JSON.stringify(jsonLd, null, 2)}\n</script>`;

  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${seoTitle}</title>
<meta name="description" content="${seoDescription}">
<meta name="keywords" content="${allKeywords}">
<meta name="author" content="${SITE_NAME}">

<!-- 正規URL(canonical) -->
<link rel="canonical" href="${canonicalUrl}">

<!-- Open Graph / SNS共有用 -->
<meta property="og:title" content="${seoTitle}">
<meta property="og:description" content="${seoDescription}">
<meta property="og:type" content="website">
<meta property="og:url" content="${canonicalUrl}">
<meta property="og:locale" content="ja_JP">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:image" content="${finalOgImageUrl}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">

<!-- Twitter Card -->
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${app.title}｜${seoSuffix}">
<meta name="twitter:description" content="${seoDescription.slice(0, 120)}">
<meta name="twitter:image" content="${finalOgImageUrl}">

<!-- 構造化データ(JSON-LD) -->
${jsonLdHTML}

<style>
  @import url('https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@400;500;700;900&family=Noto+Sans+JP:wght@400;500;700&display=swap');
  :root {
    --c-bg:#FBFBF8; --c-surface:#fff; --c-primary:${pastelPrimary};
    --c-primary-light:${pastelLight}55; --c-accent:#00A99D; --c-accent-light:#E6F6F5;
    --c-text:#3B4A54; --c-muted:#5C6B75; --c-border:#EDF1F0; --c-tag-bg:#FBFBF8;
    --radius:16px; --shadow:0 4px 24px rgba(45,36,23,0.08);
  }
  *{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:'Noto Sans JP',sans-serif;background:var(--c-bg);color:var(--c-text);line-height:1.7;}
  .site-nav{background:var(--c-surface);border-bottom:1px solid var(--c-border);padding:12px 24px;display:flex;align-items:center;gap:8px;font-size:13px;color:var(--c-muted);flex-wrap:wrap;}
  .site-nav a{color:var(--c-primary);text-decoration:none;font-weight:500;white-space:nowrap;}
  .site-nav a:hover{text-decoration:underline;}
  .site-nav .sep{color:var(--c-border);}
  .hero{background:linear-gradient(135deg,#FBFBF8,var(--c-primary-light),#FBFBF8);border-bottom:1px solid var(--c-border);padding:48px 24px 40px;text-align:center;}
  .app-icon{width:88px;height:88px;border-radius:24px;display:inline-flex;align-items:center;justify-content:center;margin-bottom:20px;box-shadow:0 8px 32px ${pastelLight}88;background:${pastelPrimary};font-family:'Zen Maru Gothic',sans-serif;font-size:44px;font-weight:900;color:white;}
  .hero h1{font-family:'Zen Maru Gothic',sans-serif;font-size:clamp(22px,5vw,34px);font-weight:900;color:var(--c-text);margin-bottom:8px;}
  .hero-sub{font-size:15px;color:var(--c-muted);margin-bottom:20px;}
  .tag-row{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-bottom:32px;}
  .tag{background:var(--c-surface);border:1px solid var(--c-border);color:var(--c-muted);font-size:12px;padding:4px 12px;border-radius:999px;font-weight:500;}
  .tag.green{background:var(--c-accent-light);border-color:var(--c-accent);color:#00857B;}
  .launch-btn{display:inline-flex;align-items:center;gap:10px;background:var(--c-primary);color:white;font-family:'Zen Maru Gothic',sans-serif;font-size:20px;font-weight:700;padding:18px 40px;border-radius:999px;text-decoration:none;box-shadow:0 6px 24px ${pastelLight}88;transition:transform 0.15s,box-shadow 0.15s;}
  .launch-btn:hover{transform:translateY(-2px);box-shadow:0 10px 32px ${pastelLight}aa;}
  .hero-mockup{display:block;width:min(780px,94%);height:auto;margin:32px auto 0;border-radius:20px;box-shadow:0 16px 48px ${pastelLight}bb;}${galleryCSS}
  .app-icon-img{width:88px;height:88px;display:inline-block;margin-bottom:20px;filter:drop-shadow(0 8px 24px ${pastelLight});}
  .launch-note{margin-top:12px;font-size:12px;color:var(--c-muted);}
  .content{max-width:800px;margin:0 auto;padding:40px 20px 80px;display:flex;flex-direction:column;gap:28px;}
  .card{background:var(--c-surface);border:1px solid var(--c-border);border-radius:var(--radius);padding:28px;box-shadow:var(--shadow);}
  .card-title{font-family:'Zen Maru Gothic',sans-serif;font-size:18px;font-weight:700;color:var(--c-text);margin-bottom:16px;display:flex;align-items:center;gap:8px;}
  .summary-text{font-size:15px;line-height:1.9;}
  .software-alert{background:#fff0f3;border:2.5px solid #e8546a;border-radius:20px;padding:22px 24px 20px;display:flex;flex-direction:column;gap:14px;}
  .software-alert-title{font-family:'Zen Maru Gothic',sans-serif;font-size:clamp(14px,2.5vw,16px);font-weight:900;color:#c0182e;display:flex;align-items:center;gap:10px;line-height:1.5;}
  .software-alert-title .sw-icon{font-size:22px;flex-shrink:0;}
  .software-alert-list{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:10px;}
  .software-alert-list li{font-size:14px;font-weight:700;color:#2d2417;display:flex;align-items:flex-start;gap:10px;line-height:1.7;}
  .software-alert-list li .sw-dot{width:10px;height:10px;background:#e8546a;border-radius:50%;flex-shrink:0;margin-top:6px;}
  .software-alert-list li strong{color:#c0182e;}
  .software-alert-divider{border:none;border-top:1.5px solid #f0b8c0;margin:0;}
  .software-alert-note{font-size:13px;font-weight:700;color:#5a2030;line-height:1.8;}
  .feature-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;}
  .feature-item{background:var(--c-tag-bg);border-radius:12px;padding:14px 16px;font-size:14px;display:flex;gap:10px;align-items:flex-start;}
  .fi-icon{font-size:18px;flex-shrink:0;margin-top:1px;} .fi-text{line-height:1.5;}
  .steps{display:flex;flex-direction:column;}
  .step{display:flex;gap:16px;align-items:flex-start;padding:14px 0;border-bottom:1px solid var(--c-border);}
  .step:last-child{border-bottom:none;}
  .step-num{width:32px;height:32px;background:var(--c-primary);color:white;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:'Zen Maru Gothic',sans-serif;font-weight:700;font-size:15px;flex-shrink:0;margin-top:2px;}
  .step-label{font-weight:700;font-size:15px;margin-bottom:2px;} .step-desc{font-size:13px;color:var(--c-muted);line-height:1.6;}
  .lesson-table{width:100%;border-collapse:collapse;font-size:14px;}
  .lesson-table th{background:var(--c-tag-bg);padding:10px 14px;text-align:left;font-weight:700;color:var(--c-muted);font-size:12px;border:1px solid var(--c-border);width:90px;white-space:nowrap;}
  .lesson-table td{padding:10px 14px;border:1px solid var(--c-border);line-height:1.7;}
  .a11y-grid{display:flex;flex-wrap:wrap;gap:10px;}
  .a11y-badge{display:flex;align-items:center;gap:6px;background:var(--c-accent-light);border:1px solid var(--c-accent);color:#00857B;font-size:13px;font-weight:500;padding:8px 14px;border-radius:999px;}
  .caution{background:#fffbea;border-left:4px solid #f0c040;border-radius:0 12px 12px 0;padding:16px 20px;font-size:14px;color:#5a4a10;line-height:1.8;}
  .bottom-launch{text-align:center;padding:40px 20px;background:linear-gradient(135deg,#FBFBF8,var(--c-primary-light));border:1px solid var(--c-border);border-radius:var(--radius);}
  .bottom-launch p{font-size:15px;color:var(--c-muted);margin-bottom:20px;}
  .back-link{display:inline-flex;align-items:center;gap:6px;color:var(--c-muted);font-size:14px;text-decoration:none;margin-top:16px;min-height:44px;}
  .back-link:hover{color:var(--c-primary);}${relatedLinks.length ? `
  .related-apps{list-style:none;display:grid;gap:10px;}
  .related-apps a{display:flex;flex-direction:column;gap:2px;padding:12px 16px;border:1px solid var(--c-border);border-radius:12px;color:var(--c-primary);text-decoration:none;min-height:48px;}
  .related-apps a:hover,.related-apps a:focus-visible{background:var(--c-tag-bg);text-decoration:underline;}
  .related-apps span{font-size:13px;color:var(--c-muted);}` : ''}
  .guide-banner{display:flex;align-items:center;gap:16px;padding:18px 22px;background:linear-gradient(120deg,#00A99D,#4DBFB3 55%,#4A8FD9);border-radius:18px;box-shadow:0 6px 22px rgba(0,169,157,0.3);text-decoration:none;color:#fff;transition:transform 0.18s,box-shadow 0.18s;}
  .guide-banner:hover{transform:translateY(-3px);box-shadow:0 10px 30px rgba(74,123,166,0.42);}
  .guide-banner-icon{font-size:26px;flex-shrink:0;line-height:1;letter-spacing:-4px;}
  .guide-banner-body{display:flex;flex-direction:column;gap:4px;flex:1;}
  .guide-banner-title{font-size:16px;font-weight:900;font-family:'Zen Maru Gothic',sans-serif;}
  .guide-banner-sub{font-size:12.5px;font-weight:500;line-height:1.6;opacity:0.95;}
  .guide-banner-arrow{font-size:24px;font-weight:900;flex-shrink:0;transition:transform 0.18s;}
  .guide-banner:hover .guide-banner-arrow{transform:translateX(5px);}
  @media(max-width:600px){.hero{padding:36px 16px 32px;}.content{padding:24px 16px 60px;}.card{padding:20px;}.feature-grid{grid-template-columns:1fr;}.launch-btn{font-size:18px;padding:16px 28px;}}
</style>

  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-8GHH7JKZMB"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', 'G-8GHH7JKZMB');
  </script>
</head>
<body>
<nav class="site-nav">
  <a href="${SITE_BASE_URL}/">トップ</a>
  <span class="sep">›</span>
  <a href="../app-intro.html">アプリ一覧</a>
  <span class="sep">›</span>
  <span>${app.title}</span>
</nav>
<section class="hero">
  ${fs.existsSync(`./assets/icons/${app.id}.png`)
    ? `<img class="app-icon-img" src="../assets/icons/${app.id}.png" alt="" width="88" height="88">`
    : `<div class="app-icon">${app.icon}</div>`}
  <h1>${app.title}</h1>
  <p class="hero-sub">${app.category} / ${app.tags_display}</p>
  <div class="tag-row">
    ${badgesHTML}${offlineTagHTML}
    <span class="tag">完全無料</span>
    <span class="tag">インストール不要</span>
  </div>
  <a href="${appLaunchLink(app, '../').href}" class="launch-btn"${appLaunchLink(app, '../').attrs}>▶ アプリをひらく →</a>
  <p class="launch-note">ブラウザでそのまま使えます。インストール不要。</p>${galleryHTML || mockupHTML}
</section>
<main class="content">
  ${softwareHTML}
  ${guideBannerHTML}
  <div class="card">
    <h2 class="card-title">概要・ねらい</h2>
    <p class="summary-text">${app.summary}</p>
  </div>
  <div class="card">
    <h2 class="card-title">主な機能</h2>
    <div class="feature-grid">${featuresHTML}</div>
  </div>
  <div class="card">
    <h2 class="card-title">おすすめの使い方</h2>
    <div class="steps">${stepsHTML}</div>
  </div>
  <div class="card">
    <h2 class="card-title">授業での活用</h2>
    <table class="lesson-table">
      <tr><th>対象</th><td>${app.lesson.target}</td></tr>
      <tr><th>ねらい</th><td>${app.lesson.goal}</td></tr>
      <tr><th>使い方</th><td>${app.lesson.howto}</td></tr>
      <tr><th>工夫</th><td>${app.lesson.tips}</td></tr>
    </table>
  </div>
  <div class="card">
    <h2 class="card-title">アクセシビリティ</h2>
    <div class="a11y-grid">${a11yHTML}</div>
  </div>${relatedHTML ? `
  ${relatedHTML}` : ''}
  <div class="caution"><strong>使用上の留意点</strong><br>${app.caution}</div>
  <div class="bottom-launch">
    <p>アプリの内容を確認したら、さっそく使ってみましょう！</p>
    <a href="${appLaunchLink(app, '../').href}" class="launch-btn"${appLaunchLink(app, '../').attrs}>▶ アプリをひらく →</a>
    <br>
    <a href="../app-intro.html" class="back-link">← アプリ一覧にもどる</a>${recordNavLinkHTML}
  </div>
</main>
</body>
</html>`;
}

// ============================================================
//  2. index.html の APPS 配列を自動生成して上書き
// ============================================================

// apps-data.json の category（日本語）→ index.html の category（英語キー）変換
const CAT_MAP = {
  '学習アプリ':   'gakushu',
  '認知支援':     'ninchi',
  '自立活動':     'jiritsu',
  '創作表現':     'sousaku',
  '教材作成ツール': 'sousaku',
};

// ============================================================
//  色ユーティリティ：iconColor から派生色(明色/暗色/タグ色)を生成
//  ・新規アプリは CARD_CLASS_MAP / THEME_CLASS_MAP に無くても、
//    iconColor を元に自動で色付けされる
// ============================================================
function hexToRgb(hex) {
  const h = hex.replace('#', '').trim();
  const v = h.length === 3
    ? h.split('').map(c => c + c).join('')
    : h.padEnd(6, '0').slice(0, 6);
  return { r: parseInt(v.slice(0,2),16), g: parseInt(v.slice(2,4),16), b: parseInt(v.slice(4,6),16) };
}
function rgbToHex(r,g,b) {
  const c = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2,'0');
  return '#' + c(r) + c(g) + c(b);
}
function lighten(hex, amount=0.45) {
  const {r,g,b} = hexToRgb(hex);
  return rgbToHex(r + (255-r)*amount, g + (255-g)*amount, b + (255-b)*amount);
}
function darken(hex, amount=0.25) {
  const {r,g,b} = hexToRgb(hex);
  return rgbToHex(r*(1-amount), g*(1-amount), b*(1-amount));
}
// HEX → HSL（色相のみ抽出してパステル化に使う）
function hexToHue(hex) {
  const {r,g,b} = hexToRgb(hex);
  const rn=r/255, gn=g/255, bn=b/255;
  const max=Math.max(rn,gn,bn), min=Math.min(rn,gn,bn);
  let h=0;
  const d=max-min;
  if (d!==0) {
    if (max===rn) h=((gn-bn)/d)%6;
    else if (max===gn) h=(bn-rn)/d+2;
    else h=(rn-gn)/d+4;
    h*=60; if (h<0) h+=360;
  }
  return h;
}
// HSL → HEX（どのまなパステルパレット共通の彩度・明度カーブ）
function hslToHex(h, s, l) {
  const c=(1-Math.abs(2*l-1))*s;
  const x=c*(1-Math.abs((h/60)%2-1));
  const m=l-c/2;
  let r,g,b;
  if (h<60){r=c;g=x;b=0;} else if (h<120){r=x;g=c;b=0;} else if (h<180){r=0;g=c;b=x;}
  else if (h<240){r=0;g=x;b=c;} else if (h<300){r=x;g=0;b=c;} else {r=c;g=0;b=x;}
  return rgbToHex((r+m)*255,(g+m)*255,(b+m)*255);
}
// アプリIDから安全なCSSクラス名を生成
function safeClassName(prefix, name) {
  return prefix + String(name).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
}

// ============================================================
//  order を「真の順位」として解釈してカテゴリ内ソート
//  ・order がないアプリは元の順序を維持
//  ・order があるアプリを order 値の小さい順で取り出し、
//    1-indexed の希望位置に順次「挿入」する
//  ・複数のアプリが同じ位置を希望する場合は order 値の小さい方が先
// ============================================================
function sortAppsByOrder(appsList) {
  // orderあり/なしで分割
  const withOrder = appsList
    .map((a, idx) => ({ a, idx }))
    .filter(x => typeof x.a.order === 'number')
    .sort((x, y) => x.a.order - y.a.order || x.idx - y.idx);
  const withoutOrder = appsList.filter(a => typeof a.order !== 'number');

  // orderなしを並べたベース配列に、orderありを順に挿入
  const result = withoutOrder.slice();
  for (const { a } of withOrder) {
    // a.order=N → 「N番目に置く」 = 配列インデックス N-1 に挿入
    // 範囲外は両端にクランプ
    const pos = Math.max(0, Math.min(result.length, a.order - 1));
    result.splice(pos, 0, a);
  }
  return result;
}

// filename → cardClass のマッピング（既存アプリの色を維持）
const CARD_CLASS_MAP = {
  'hiragana-learn':  'card-hiragana',
  'katakana-app':    'card-katakana',
  'nazori-app':      'card-nazori',
  'janken-app':      'card-janken',
  'shiritori2':      'card-shiritori',
  'okane-app':       'card-okane',
  'register-app':    'card-register',
  'tokei-app':       'card-tokei',
  'schedule-app':    'card-schedule',
  'timetable-app':   'card-timetable',
  'bosai-app':       'card-bosai',
  'matching-app':    'card-matching',
  'sugoroku-app':    'card-sugoroku',
  'tyushi':          'card-hikaru',
  'cup_game':        'card-cupgame',
  'sst-app':         'card-sst',
  'kimochi-board':   'card-board',
  'drawing-app':     'card-oekaki',
   'yomikaki-app':    'card-yomikaki',
  // 'slideshow-sakusei' はマッピングせず動的生成(新iconColor黄緑で全ページ統一。oekaki=緑系との重複を回避)
  'directions-app':  'card-directions', // 専用色(ティール系)
};

// need/input は apps-data.json 側では canonical slug のまま保持し(日本語ラベルの二重管理を避ける)、
// 利用者向けの日本語検索語はここで最小限のmappingから生成する(APPS配列生成時のみ展開)。
// 語彙は既存6目的入口の文言・apps-data記述と整合する範囲に限定し、同義語を増やしすぎない。
const NEED_SEARCH_LABELS = {
  // 各行の先頭が表示名(平易な言葉が前、枠組みの言葉は括弧内)。その後ろは従来からの検索語(検索の連続性のため維持)。
  communicate: ['気持ちを伝える（コミュニケーション）', '気持ち', '伝える', '気持ちを伝えたい'],
  time:        ['時間', '見通し', '時間の見通しを持たせたい'],
  literacy:    ['ことば・読み書き（国語）', '文字', '読み書き', '文字・読み書きを学びたい'],
  life:        ['生活', '生活スキル', '生活スキルを育てたい'],
  social:      ['友達との関わり（人間関係の形成）', '友達', '関わり', '友達との関わりを育てたい'],
  numbers:     ['かず・かたち（算数）'],
  create:      ['つくる・表現する（図工・音楽）'],
  notice:      ['見る・気づく（環境の把握）'],
  choose:      ['えらぶ・伝える（コミュニケーション）'],
};
const INPUT_SEARCH_LABELS = {
  touch:    ['タッチ'],
  switch:   ['スイッチ', 'スイッチ入力'],
  gaze:     ['視線', '視線入力'],
  keyboard: ['キーボード'],
  gamepad:  ['ゲームパッド'],
};
function expandSearchLabels(slugs, table) {
  return (slugs || [])
    .map(slug => [slug, ...(table[slug] || [])].join(' '))
    .join(' ');
}

function generateAppsArray(apps) {
  const catOrder = ['gakushu', 'ninchi', 'jiritsu', 'sousaku'];
  const catLabels = { gakushu: '学習アプリ', ninchi: '認知支援', jiritsu: '自立活動', sousaku: '創作表現' };

  // categoryを英語キーに変換してソート、未マッピングなら専用クラス名を付与
  const mapped = apps.map(app => {
    const mapped = CARD_CLASS_MAP[app.filename];
    const dynamic = !mapped && !app.cardClass;
    return {
      ...app,
      _cat: CAT_MAP[app.category] || 'gakushu',
      _cardClass: app.cardClass || mapped || safeClassName('card-', app.filename),
      _dynamicCard: dynamic,  // 動的CSS注入対象
    };
  });
  // カテゴリ別にグループ化し、各カテゴリ内で order を「真の順位」として並べる
  const byCat = {};
  for (const app of mapped) {
    if (!byCat[app._cat]) byCat[app._cat] = [];
    byCat[app._cat].push(app);
  }
  // catOrder の順番で結合、各カテゴリ内は sortAppsByOrder で並べる
  const sorted = [];
  for (const cat of catOrder) {
    if (byCat[cat]) sorted.push(...sortAppsByOrder(byCat[cat]));
  }
  // catOrder に無いカテゴリも末尾に追加(安全策)
  for (const cat of Object.keys(byCat)) {
    if (!catOrder.includes(cat)) sorted.push(...sortAppsByOrder(byCat[cat]));
  }
  mapped.length = 0;
  mapped.push(...sorted);

  let currentCat = '';
  const lines = ['const APPS = ['];
  for (const app of mapped) {
    if (app._cat !== currentCat) {
      currentCat = app._cat;
      lines.push('  // ' + (catLabels[currentCat] || currentCat));
    }
    const need    = JSON.stringify(app.need || []);
    const input   = JSON.stringify(app.input || []);
    // 検索用: canonical slugを日本語検索語へ展開(apps-data.json側には日本語ラベルを保存しない)
    const needText  = JSON.stringify(expandSearchLabels(app.need, NEED_SEARCH_LABELS));
    const inputText = JSON.stringify(expandSearchLabels(app.input, INPUT_SEARCH_LABELS));
    // feature相当の検索語は新規フィールドを設けず、既存の a11y[] / features[].title を平坦化して流用する
    const a11yText     = JSON.stringify((app.a11y || []).join(' '));
    const featuresText = JSON.stringify((app.features || []).map(f => f.title).join(' '));
    const extras = [
      app.isNew          ? 'isNew: true'          : '',
      app.isRecommend    ? 'isRecommend: true'    : '',
      app.isComing       ? 'isComing: true'       : '',
      app.isOfflineReady ? 'isOfflineReady: true' : '',
    ].filter(Boolean).join(', ');
    // 一覧カードの説明文: apps-data.json に任意項目 cardDesc(カード専用の文)がある教材だけそれを使い、
    // ない教材は今までどおり summary の先頭30字を使う(summary 自体・詳細ページの表示は変えない)。
    const cardDesc = (typeof app.cardDesc === 'string' && app.cardDesc) ? app.cardDesc : app.summary.slice(0, 30);
    lines.push('  {');
    const iconImgPath = fs.existsSync('./assets/icons/' + app.id + '.png') ? 'assets/icons/' + app.id + '.png' : '';
    const mockupImgPath = fs.existsSync('./assets/mockups/' + app.id + '.png') ? 'assets/mockups/' + app.id + '.png' : '';
    lines.push('    name: ' + JSON.stringify(app.title) + ', link: "app-details/' + app.filename + '-detail.html", icon: ' + JSON.stringify(app.icon) + ', iconImg: ' + JSON.stringify(iconImgPath) + ', mockupImg: ' + JSON.stringify(mockupImgPath) + ', desc: ' + JSON.stringify(cardDesc) + ', tag: ' + JSON.stringify(app.tags_display) + ',');
    lines.push('    category: "' + app._cat + '", cardClass: "' + app._cardClass + '"' + (extras ? ', ' + extras : '') + ',');
    lines.push('    need:' + need + ', input:' + input + ',');
    lines.push('    needText:' + needText + ', inputText:' + inputText + ',');
    lines.push('    a11yText:' + a11yText + ', featuresText:' + featuresText);
    lines.push('  },');
  }
  lines.push('];');
  return { code: lines.join('\n'), mapped };
}

// 動的カードCSS(新規アプリ用)を生成
// ・iconColorの「色相」だけを使い、彩度・明度は「どのまな」パステルパレット共通の値で再構成する
//   (どんなiconColorが指定されても、必ずやさしいパステル系になる)
function generateDynamicCardCSS(mappedApps) {
  const rules = [];
  for (const app of mappedApps) {
    if (!app._dynamicCard) continue;
    const base = app.iconColor || '#5B3FD4';
    const h = hexToHue(base);
    const light  = hslToHex(h, 0.48, 0.905); // 背景グラデ（明るいパステル）
    const dark   = hslToHex(h, 0.42, 0.825); // 背景グラデ（やや濃いパステル）
    const border = hslToHex(h, 0.40, 0.68); // ホバー時のボーダー
    const tagBg  = hslToHex(h, 0.50, 0.955); // タグ背景（ごく薄く）
    const tagFg  = hslToHex(h, 0.40, 0.36); // タグ文字（読みやすい濃さ）
    const cls = app._cardClass;
    rules.push(`  .${cls} .card-preview { background: linear-gradient(135deg, ${light} 0%, ${dark} 100%); }`);
    rules.push(`  .${cls}:hover { border-color: ${border}; }`);
    rules.push(`  .${cls} .card-tag { background: ${tagBg}; color: ${tagFg}; }`);
  }
  return rules.join('\n');
}

function updateIndexHTML(result) {
  const indexPath = './index.html';
  if (!fs.existsSync(indexPath)) {
    console.log('⚠️  index.html が見つかりません。スキップします。');
    return;
  }
  let html = fs.readFileSync(indexPath, 'utf-8');
  // const APPS = [ ... ]; の部分を置き換え
  const start = html.indexOf('const APPS = [');
  const end   = html.indexOf('];', start) + 2;
  if (start === -1 || end < 2) {
    console.log('⚠️  index.html の APPS 配列が見つかりません。スキップします。');
    return;
  }
  html = html.slice(0, start) + result.code + html.slice(end);

  // ── 動的カードCSSを <style id="dynamic-card-css"> として注入 ──
  const dynCSS = generateDynamicCardCSS(result.mapped);
  const dynStart = '<style id="dynamic-card-css">';
  const dynEnd   = '</style><!-- /dynamic-card-css -->';
  const block    = `${dynStart}\n${dynCSS}\n${dynEnd}`;
  const existIdx = html.indexOf(dynStart);
  if (existIdx !== -1) {
    // 既存ブロックを置き換え
    const tailIdx = html.indexOf(dynEnd, existIdx) + dynEnd.length;
    html = html.slice(0, existIdx) + block + html.slice(tailIdx);
  } else if (dynCSS) {
    // 新規挿入: </head> の直前
    const headEnd = html.indexOf('</head>');
    if (headEnd !== -1) html = html.slice(0, headEnd) + '\n' + block + '\n' + html.slice(headEnd);
  }

  // VS除去は廃止(絵文字を壊すため)
  // ── JavaScript エラー自動修正 ──
  const jsFixRes = fixIndexJsBugs(html);
  html = jsFixRes.html;
  // ── ファビコン注入 ──
  const favRes = injectFavicon(html);
  html = favRes.html;
  fs.writeFileSync(indexPath, html, 'utf-8');
  console.log('✅ index.html の APPS 配列を更新しました');
  if (dynCSS) console.log(`✅ index.html に新規アプリ用のカードCSSを動的注入 (${(dynCSS.match(/\n/g)||[]).length}行)`);
  if (jsFixRes.fixes.length > 0) console.log(`🔧 index.html のJSバグを自動修正: ${jsFixRes.fixes.join(', ')}`);
  if (favRes.action !== 'skipped') console.log(`✅ index.html にファビコンを ${favRes.action} (action=${favRes.action})`);
}

// ============================================================
//  index.html のJavaScriptバグを自動修正
//  ・未定義関数の呼び出しを安全にコメントアウト
//  ・既知の不具合パターンに対応
//  冪等: 既に修正済みなら何もしない
// ============================================================
function fixIndexJsBugs(html) {
  const fixes = [];
  // 修正1: resetMetaFilter() が未定義なのに呼ばれていてエラーで止まる
  //  → 関数定義が存在しなければ、呼び出し行をコメントアウト
  if (html.includes('resetMetaFilter()') && !html.match(/function\s+resetMetaFilter\s*\(/)) {
    // 既にコメントアウト済みの行はマッチしないように先頭の空白を許容
    const before = html;
    html = html.replace(
      /^(\s*)resetMetaFilter\(\);(\s*\/\/.*)?$/gm,
      '$1// resetMetaFilter(); // [auto-fixed by generate.js] 関数が未定義のため無効化'
    );
    if (html !== before) fixes.push('resetMetaFilter() を無効化');
  }
  return { html, fixes };
}

// ============================================================
//  3. app-intro.html の panel-all カードを自動生成して上書き
// ============================================================
const BASE_URL = 'https://donomana.jp';
const BASE_PATH = ''; // カスタムドメイン(donomana.jp)はサイトルートから配信されるため空文字

// 🏠 ホームボタン: 全ページ共通のフローティングボタン設定
// つかいかたボタン(束2)の設定表。説明と使い方は buildHelpBtnHTML の直前のコメントを参照。
const HELP_BTN_APPS = {
  'bosai-app':             { controls: 'help-modal' },
  'cashless-app':          { controls: 'helpSheet', plain: true },
  'cup_game':              { controls: 'helpOverlay' },
  'dotchiga-ii-app':       { controls: 'helpPanel' },
  'hiragana-learn':        { controls: 'help', tabindex0: true },
  'janken-app':            { controls: 'howto-overlay', onclick: 'openHowto()' },
  'junban-miyou-app':      { controls: 'helpPanel' },
  'katachi-awase-app':     { controls: 'helpPanel' },
  'katakana-app':          { controls: 'help', tabindex0: true },
  'kurabeyou-app':         { controls: 'helpPanel' },
  'matching-app':          { controls: 'how-ov' },
  'miru-hirogaru-app':     { controls: 'helpPanel' },
  'mitsukete-touch-app':   { controls: 'helpPanel' },
  'ongaku-app':            { controls: 'modal-help' },
  'ringo-potton-app':      { controls: 'helpSheet', plain: true },
  'sakana-tsuri':          { controls: 'helpPanel' },
  'sawatte-hirogaru-app':  { controls: 'helpOverlay' },
  'tokei-app':             { controls: 'helpModal' }
};
const HELP_BTN_START = '<!-- help-btn: 自動挿入 (generate.js) -->';
const HELP_BTN_END   = '<!-- /help-btn -->';
// 周辺ボタン共通化 束5: つかいかたへの追記(説明は injectHelpChromeNoteToAppHtmls の直前のコメントを参照)
const HELP_CHROME_NOTE_TEXT = 'がめんの ボタンは、せっていの はぐるまから「うすく」「かくす」にできます。かくしたときは、右下の しるしを 2びょう おしつづけると もどります。';
const HELP_CHROME_NOTE_START = '<!-- help-chrome-note: 自動挿入 (generate.js) -->';
const HELP_CHROME_NOTE_END   = '<!-- /help-chrome-note -->';
// 見出し(🔘 がめんの ボタン)と薄い背景の囲みは、18教材で同じ形。教材のCSSに左右されないよう、スタイルはインラインで持つ(暗い配色の教材でも読める半透明の地)
const HELP_CHROME_NOTE_WRAP = x => [
  '<div data-donomana-help-note="chrome" style="margin:14px 0 4px;padding:10px 12px;border-radius:10px;background:rgba(0,169,157,.14);border:1px solid rgba(0,169,157,.5);text-align:left;">',
  '<h4 style="margin:0 0 4px;font-size:1em;font-weight:800;color:inherit;">🔘 がめんの ボタン</h4>',
  '<p style="margin:0;">' + x + '</p>',
  '</div>'
].join('\n');
const HOME_BTN_SKIP_APPS = new Set(['scratch-app']); // 既に独自のヘッダー内リンクを実装済み
const HOME_BTN_HTML = [
  '<!-- home-btn: 自動挿入 (generate.js) -->',
  '<style>#donomanaHomeBtn:focus-visible{outline:3px solid #00A99D;outline-offset:2px;}</style>',
  // 相対パス(/)を使う: BASE_URLの絶対URLだとローカル開発サーバー/ブランチ環境から
  // クリックすると本番donomana.jpへ離脱してしまう(SST-COMMON-RECORD-DETAIL-FIX-1、
  // ローカル検証中に「学習のきろく」ボタン経由で本番へ遷移し記録が反映されないように
  // 見えた不具合の根本原因)。本番はサイトルート配信(BASE_PATH='')のため挙動は同じ。
  `<a href="/" id="donomanaHomeBtn" data-donomana-chrome="home" class="scannable" data-scan="1" aria-label="どのまな トップページへ戻る" title="どのまな トップページへ戻る" style="position:fixed;top:12px;left:12px;z-index:99999;min-width:44px;min-height:44px;border-radius:50%;background:rgba(255,255,255,0.92);display:flex;align-items:center;justify-content:center;font-size:20px;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,0.2);transition:transform .15s,box-shadow .15s;" onmouseover="this.style.transform='scale(1.08)'" onmouseout="this.style.transform='scale(1)'">🏠</a>`,
  '<!-- /home-btn -->'
].join('\n');

// ⛶🔒 全画面表示・画面ロック: 既に独自実装済みのアプリはスキップする
const FS_SKIP_APPS = new Set([
  'hiragana-learn','katakana-app','register-app','schedule-app',
  'timetable-app','matching-app','sugoroku-app','tyushi','cup_game','sst-app',
  'drawing-app','directions-app','suji-manabou','gaze-keyboard','mogura-tataki',
  'ongaku-app','scratch-app',
  'nazorin-print' // 印刷専用ツールのため全画面表示は不要
]);
const LOCK_SKIP_APPS = new Set(['scratch-app','sugoroku-app','tyushi','sst-app','nazorin-print']);

// SR_SKIP_APPS: 既にアプリ本体が学習コンテンツの読み上げを多用しており、
// 汎用の「タップで読み上げ」機能を重ねると音声が競合・中断してしまうアプリ
// → これらのアプリでは 表示モード/文字の大きさ は提供し、読み上げ機能だけ外す
const SR_SKIP_APPS = new Set(['hiragana-learn', 'katakana-app', 'suji-manabou', 'nazorin-print', 'kurabeyou-app', 'katachi-awase-app', 'ringo-potton-app', 'cashless-app']); // cashless-app: 金額・お店の名前・残高を教材自身が読み上げるため共通の選択読み上げと重ねない // ringo-potton-app: 数唱を教材自身が読み上げるため共通の選択読み上げと重ねない // nazorin-print: 印刷専用ツールのため読み上げ不要、kurabeyou-app・katachi-awase-app: 学習コンテンツ自体の読み上げと重ねない

// TRIM_GENERATED_BLANK_LINE_WS_APPS: buildA11yPanelHTML()内の`  ${srScriptHTML}`
// `    ${proxyScriptHTML}`は、固定インデントのスペースを置いた行へ、値が改行文字
// から始まる文字列(includeSR=false/proxy未設定時は空文字列)を差し込む構造になって
// おり、この構造自体はFISHING-APP-CLEAN-CHECKPOINT-AND-RELEASE-READINESS-1より前から
// 存在する、どのアプリの生成物にも共通する挙動(空白文字だけの行=行末空白を生成する)
// であることを確認済み(buildA11yPanelHTMLのテンプレート文字列そのものには該当する
// 行末空白の記述は無く、展開時にのみ発生する)。これを全アプリの生成物へ一括修正する
// のは本Phaseの scope外の広範な変更になるため採らず、このSetに明示登録したアプリの
// 生成物にのみ、空白のみの行から行末空白を取り除く後処理を適用する(他アプリの生成物
// は1バイトも変更しない、injectA11yPanelToAppHtmls/詳細ページ生成の両方で使用)。
const TRIM_GENERATED_BLANK_LINE_WS_APPS = new Set(['sakana-tsuri', 'cashless-app']); // cashless-app: 新規教材のcheckpointで git diff --check を空にするため(sakana-tsuriと同じ扱い)
// TRIM_GENERATED_TRAILING_WS_APPS: buildA11yPanelHTML()の「すべてリセット」ハンドラ(`applyContrast('normal'); applyFont('normal'); ${srResetHTML}`)は、
// srResetHTML が空のアプリ(SR_SKIP_APPS)で内容の後ろに空白を残す(行末空白)。この Set に登録したアプリの生成物にのみ、行末の空白を取り除く
// 後処理を適用する(他アプリの生成物は1バイトも変更しない)。cashless-app: Phase 2 の checkpoint で git diff --check を空にし、再生成でも戻らないようにするため。
const TRIM_GENERATED_TRAILING_WS_APPS = new Set(['cashless-app']);

// 🔧 既存の独自設定ボタンを持つアプリ: セレクタを指定すると、
// ・元のボタンは非表示にする
// ・統一パネルに「このアプリの詳細設定を開く」ボタンを追加し、
//   クリック時に元のボタンと同じ動作を呼び出す(元の機能はそのまま活かす)
const SETTINGS_PROXY = {
  'hiragana-learn':     { selector: '.tab-btn[data-tab="settings"]', label: '🔧 このアプリの詳細設定を開く' },
  'katakana-app':       { selector: '.tab-btn[data-tab="settings"]', label: '🔧 このアプリの詳細設定を開く' },
  'suji-manabou':       { selector: '.tab-btn[data-tab="settings"]', label: '🔧 このアプリの詳細設定を開く' },
  'nazori-app':         { selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'janken-app':         { selector: '.btn-settings', label: '🔧 このアプリの詳細設定を開く' },
  'shiritori2':         { selector: '.settings-btn', label: '🔧 このアプリの詳細設定を開く' },
  'okane-app':          { selector: '[onclick="openSettingsModal()"]', label: '🔧 このアプリの詳細設定を開く' },
  'register-app':       { selector: '#settings-btn', label: '🔧 このアプリの詳細設定を開く' },
  'schedule-app':       { selector: '#tab-settings', label: '🔧 このアプリの詳細設定を開く' },
  'yomikaki-app':       { selector: '#tab-settings', label: '🔧 このアプリの詳細設定を開く' },
  'bosai-app':          { selector: '#settings-open-btn', label: '🔧 このアプリの詳細設定を開く' },
  'matching-app':       { selector: '#btn-settings', label: '🔧 このアプリの詳細設定を開く' },
  'sugoroku-app':       { selector: '#setbtn', label: '🔧 このアプリの詳細設定を開く' },
  'tyushi':             { selector: '#settings-btn', label: '🔧 このアプリの詳細設定を開く' },
  'cup_game':           { selector: '#gearBtn', label: '🔧 このアプリの詳細設定を開く' },
  'sst-app':            { selector: '.hdr-gear', label: '🔧 このアプリの詳細設定を開く' },
  'kimochi-board':      { selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'drawing-app':        { selector: '#gaze-toggle-btn', label: '👁 視線入力の設定を開く' },
  'slideshow-sakusei':  { selector: '[onclick="openA11y()"]', label: '🔧 スイッチスキャン等の詳細設定を開く' },
  'directions-app':     { selector: '[onclick="nav(\'settings\')"]', label: '🔧 このアプリの詳細設定を開く' },
  'time-timer':         { selector: '#settingsToggle', label: '🔧 このアプリの詳細設定を開く' },
  'kyou-no-kiroku':     { selector: '#a11yBtn', label: '🔧 スイッチスキャン等の詳細設定を開く' },
  'gaze-keyboard':      { selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'mogura-tataki':      { selector: '#btnSet, #homeSetBtn', label: '🔧 このアプリの詳細設定を開く' },
  'scratch-app':        { selector: '#setBtn', label: '🔧 このアプリの詳細設定を開く' },
  'kurabeyou-app':      { selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'katachi-awase-app':  { selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'miru-hirogaru-app':  { selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'mitsukete-touch-app':{ selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'junban-miyou-app':   { selector: '#setBtn', label: '🔧 このアプリの詳細設定を開く' },
  'dotchiga-ii-app':    { selector: '#settingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  'sawatte-hirogaru-app': { selector: '#openTeacherSettingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  // Phase FISHING-APP-TIMING-SPEED-AND-LEARNING-RECORD-1: sakana-tsuri.html's own
  // #sakanaSettingsBtn + settingsPanel code comment already documented this exact
  // {selector,label} pair as what it was hand-built to match (written ahead of actual
  // apps-data.json registration) — this entry is what makes that match real.
  'sakana-tsuri':       { selector: '#sakanaSettingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  // Phase COMMON-A11Y-SETTINGS-PROXY-GAP-FIX-1: timetable-app.html・ongaku-app.htmlは
  // いずれも共通A11yパネルから到達できる独自設定UIを既に持っているが、この
  // マップへの登録が欠落していた(Common A11y Widget Design Contract v1.0の
  // 現状棚卸しで判明)。nazorin-printは独自設定UI自体を持たないため
  // 未登録のままで正しく、この2件とは事情が異なる。
  // (tokei-appは RECORD-ENTRY-UNIFY-4A で「せってい」を新設したため、下の登録がある。)
  // timetable-app: 設定は#sec-settingsという独自タブ(.tab-btn群の1つ)。
  // onclickのみでid/data-tab属性を持たないため、属性値セレクタで指定する
  // (okane-appの[onclick="openSettingsModal()"]と同じ考え方)。
  'timetable-app':      { selector: '[onclick="switchTab(\'settings\',this)"]', label: '🔧 このアプリの詳細設定を開く' },
  // ongaku-app: 設定は#btn-teacher-settings(PIN入力modalを開く、既存のPIN保護は
  // 変更しない)。#modal-pinは.screen配下ではない独立したoverlayのため、
  // ボタン自身がdisplay:noneの画面配下にあってもclick()で正しくPIN modalが
  // 開く(okane-app等の既存function-invoking proxy entryと同じ前提)。
  'ongaku-app':         { selector: '#btn-teacher-settings', label: '🔧 このアプリの詳細設定を開く' },
  // りんごポットン(ringo-potton-app): 設定入口は共通A11yパネルのこの1つのみ。#ringoSettingsBtnは
  // 常に非表示で、自アプリのSwitch Scan候補にもTab順序にも含めない(opacity:0+tabindex=-1で足りる)。
  'ringo-potton-app':   { selector: '#ringoSettingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  // キャッシュレス(cashless-app): ringo-potton-appと同じ方式。設定入口は共通A11yパネルのこの1つのみで、
  // #cashlessSettingsBtnは常に非表示(opacity:0+tabindex=-1)。Switch Scan候補・Tab順序にも含めない。
  'cashless-app':       { selector: '#cashlessSettingsBtn', label: '🔧 このアプリの詳細設定を開く' },
  // とけい(tokei-app): 記録の入口だけを置く「せってい」を新設(RECORD-ENTRY-UNIFY-4A)。設定入口は共通A11yパネルのこの1つのみで、
  // #tokeiSettingsBtn は常に非表示(opacity:0+tabindex=-1)。Switch Scan候補・Tab順序には含めない。
  'tokei-app':          { selector: '#tokeiSettingsBtn', label: '🔧 このアプリの詳細設定を開く' },
};

// アプリごとに読み上げセクションの有無・既存設定への橋渡しを切り替えてパネルHTML/JSを生成する
// ============================================================
//  周辺ボタンの「がめんの ボタン」共通基盤(束1: 仕組みのみ・支援者向けUIなし)
//  契約書: docs/design-system/donomana-peripheral-chrome-contract-v1_0.md
//  ・html要素の data-donomana-chrome-mode="normal|thin|hidden" で3段階を表す。
//    保存は localStorage 'donomana-a11y-chrome'(キーなし・未知の値は normal)。
//  ・目印 data-donomana-chrome="home|fs|lock|help|settings|record" を持つ要素が対象。
//    「かくす」では歯車を含む全てを消し、代わりに小さく薄い復元の印(#donomanaChromeMark)だけを出す。
//    印は歯車とは別の要素(ボタンではない)。教材によっては歯車をIDで走査候補へ直接足すため、
//    歯車そのものを印にすると走査候補に残ってしまう。そのため歯車は他と同じく消す。
//  ・既定(normal)では何も変えない(CSSは thin / hidden のときだけ効く)。
//  ・束1では支援者がモードを変えるUIは出さない(束5)。
// ============================================================
const CHROME_MODE_HEAD_HTML = [
  '<!-- chrome-mode-head: ちらつき防止(保存値をhtml要素へ先に反映) -->',
  '<script>(function(){try{var m=localStorage.getItem(\'donomana-a11y-chrome\');if(m!==\'thin\'&&m!==\'hidden\'){m=\'normal\';}document.documentElement.setAttribute(\'data-donomana-chrome-mode\',m);}catch(e){document.documentElement.setAttribute(\'data-donomana-chrome-mode\',\'normal\');}})();</script>',
  '<style>',
  '/* うすく: 不透明度のみ変える。大きさ(44px)・位置・クリックは変えない。フォーカス/ホバー/操作中は戻す */',
  'html[data-donomana-chrome-mode="thin"] [data-donomana-chrome]{opacity:.45!important;transition:opacity .15s;}',
  'html[data-donomana-chrome-mode="thin"] [data-donomana-chrome]:hover,html[data-donomana-chrome-mode="thin"] [data-donomana-chrome]:focus,html[data-donomana-chrome-mode="thin"] [data-donomana-chrome]:focus-visible,html[data-donomana-chrome-mode="thin"] [data-donomana-chrome]:active,html[data-donomana-chrome-mode="thin"] [data-donomana-chrome][aria-expanded="true"]{opacity:1!important;}',
  '/* かくす: 目印のある要素(歯車を含む)を全て消し、小さく薄い復元の印だけを出す(2秒長押しで戻る) */',
  'html[data-donomana-chrome-mode="hidden"] [data-donomana-chrome]{display:none!important;}',
  'html[data-donomana-chrome-mode="hidden"] #donomanaA11yPanel{display:none!important;}',
  '/* 束5: つかいかたの説明を開いている間は、周辺ボタン(と、共通のロック・全画面・つかいかたを包む固定の入れ物。入れ物が最前面でとじる操作を塞がないように)が説明の文字に重ならないよう隠す。設定の歯車と設定パネルも隠す(説明を開いている間は設定を開けない。閉じれば歯車が戻り、設定を開ける。2026-12-31 Nishio 決定)。閉じれば、これまでどおり見えて押せる。開閉は教材側が #donomanaHelpBtn の aria-expanded で示している */',
  'html:has(#donomanaHelpBtn[aria-expanded="true"]) :is([data-donomana-chrome],#donomanaA11yPanel,div:has(> #donomanaLockBtn),div:has(> #donomanaFsBtn),div:has(> #donomanaHelpBtn)){visibility:hidden!important;}',
  '#donomanaChromeMark{display:none;}',
  'html[data-donomana-chrome-mode="hidden"] #donomanaChromeMark{display:flex;position:fixed;right:16px;bottom:16px;z-index:99998;width:26px;height:26px;border-radius:50%;align-items:center;justify-content:center;font-size:13px;line-height:1;color:#fff;opacity:.5;background:conic-gradient(#00A99D calc(var(--dn-hold,0)*360deg),rgba(0,169,157,.4) 0);-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}',
  'html[data-donomana-chrome-mode="hidden"] #donomanaChromeMark::before{content:"";position:absolute;top:-9px;right:-9px;bottom:-9px;left:-9px;}',
  'html[data-donomana-chrome-mode="hidden"][data-donomana-lock="on"] #donomanaChromeMark::after{content:"\\1F512";position:absolute;top:-9px;left:-9px;font-size:11px;line-height:1;}',
  '#donomanaChromeHint{position:fixed;right:16px;bottom:52px;z-index:99998;max-width:calc(100vw - 32px);padding:8px 12px;border-radius:10px;background:rgba(0,0,0,.82);color:#fff;font:700 13px/1.4 "Noto Sans JP",sans-serif;pointer-events:none;}',
  '@media (prefers-reduced-motion:reduce){html[data-donomana-chrome-mode="thin"] [data-donomana-chrome]{transition:none;}}',
  '</style>',
  '<!-- /chrome-mode-head -->'
].join('\n');

const CHROME_MODE_ENGINE_HTML = [
  '<!-- chrome-mode-engine: 周辺ボタンの3段階(束1: 仕組み / 束5: 設定UIと Esc 長押し) -->',
  '<script>',
  '(function(){',
  '  var KEY = \'donomana-a11y-chrome\', ATTR = \'data-donomana-chrome-mode\';',
  '  var HOLD_MS = 2000, MOVE_TOL = 24, HINT_MS = 2500;',
  '  var root = document.documentElement;',
  '  var saved = new WeakMap();',
  '  var current = null, holdRaf = 0, holdStart = 0, holdSrc = \'\', holdX = 0, holdY = 0, hintTimer = null, suppressClick = false;',
  '  function valid(m){ return m === \'normal\' || m === \'thin\' || m === \'hidden\'; }',
  '  function readStored(){ try { var m = localStorage.getItem(KEY); return valid(m) ? m : \'normal\'; } catch (e) { return \'normal\'; } }',
  '  function items(){ return Array.prototype.slice.call(document.querySelectorAll(\'[data-donomana-chrome]\')); }',
  '  // 復元の印: ボタンではない独立した要素(Tab対象でも走査候補でもない)。「かくす」のときだけCSSで表示される',
  '  function mark(){',
  '    var m = document.getElementById(\'donomanaChromeMark\');',
  '    if (!m && document.body) { m = document.createElement(\'div\'); m.id = \'donomanaChromeMark\'; m.setAttribute(\'aria-hidden\', \'true\'); m.textContent = \'\\u2699\'; document.body.appendChild(m); }',
  '    return m;',
  '  }',
  '  function onMark(e){ var m = document.getElementById(\'donomanaChromeMark\'); return !!m && !!e.target && (e.target === m || m.contains(e.target)); }',
  '  // 「かくす」: 走査候補・Tab候補から外す。元の状態を記録し、戻すときに復元する',
  '  function suspend(el){',
  '    if (saved.has(el)) return;',
  '    saved.set(el, { scannable: el.classList.contains(\'scannable\'), scan: el.getAttribute(\'data-scan\'), inert: el.hasAttribute(\'inert\') });',
  '    el.classList.remove(\'scannable\'); el.removeAttribute(\'data-scan\');',
  '    el.classList.remove(\'scan-focus\', \'scanning\', \'scan-highlight\'); // 束4: 走査の強調が、隠したボタンに残ったまま戻らないようにする',
  '    el.setAttribute(\'inert\', \'\');',
  '  }',
  '  function resume(el){',
  '    var r = saved.get(el); if (!r) return; saved.delete(el);',
  '    if (r.scannable) el.classList.add(\'scannable\');',
  '    if (r.scan !== null) el.setAttribute(\'data-scan\', r.scan);',
  '    if (!r.inert) el.removeAttribute(\'inert\');',
  '  }',
  '  // 束4: 候補関数 buildScanItems() の結果から、「かくす」のときだけ周辺ボタン(目印つき)を除く。',
  '  // normal / thin では戻り値をそのまま返す(既定の走査候補を変えない)。教材ごとの直しを要らなくするための共通の受け口',
  '  function wrapScan(){',
  '    var f = window.buildScanItems;',
  '    if (typeof f !== \'function\' || f.__donomanaChromeScan) return;',
  '    var w = function(){',
  '      var r = f.apply(this, arguments);',
  '      if (current !== \'hidden\' || !r || typeof r.length !== \'number\' || typeof r === \'string\') return r;',
  '      var a = Array.prototype.slice.call(r), out = a.filter(function(e){ return !(e && e.closest && e.closest(\'[data-donomana-chrome]\')); });',
  '      return out.length === a.length ? r : out;',
  '    };',
  '    w.__donomanaChromeScan = true;',
  '    window.buildScanItems = w;',
  '  }',
  '  function notify(mode, prev){',
  '    try { document.dispatchEvent(new CustomEvent(\'donomana:chrome-change\', { detail: { mode: mode, previous: prev } })); } catch (e) {}',
  '    if (typeof window.refreshSwitchScanItems === \'function\') { try { window.refreshSwitchScanItems(); } catch (e) {} }',
  '  }',
  '  function hideHint(){ var h = document.getElementById(\'donomanaChromeHint\'); if (h) h.remove(); clearTimeout(hintTimer); }',
  '  function showHint(){',
  '    hideHint();',
  '    var h = document.createElement(\'div\'); h.id = \'donomanaChromeHint\'; h.setAttribute(\'aria-hidden\', \'true\');',
  '    h.textContent = \'2びょう おしつづけると もどるよ\';',
  '    document.body.appendChild(h);',
  '    hintTimer = setTimeout(hideHint, HINT_MS);',
  '  }',
  '  function setRing(p){ var m = document.getElementById(\'donomanaChromeMark\'); if (m) m.style.setProperty(\'--dn-hold\', String(p)); }',
  '  function cancelHold(){ if (holdRaf) cancelAnimationFrame(holdRaf); holdRaf = 0; holdSrc = \'\'; setRing(0); }',
  '  function startHold(src, x, y){',
  '    if (current !== \'hidden\' || holdSrc) return;',
  '    holdSrc = src; holdStart = performance.now(); holdX = x || 0; holdY = y || 0;',
  '    (function tick(){',
  '      if (!holdSrc) return;',
  '      var p = Math.min(1, (performance.now() - holdStart) / HOLD_MS);',
  '      setRing(p);',
  '      if (p >= 1) { var wasPointer = holdSrc === \'pointer\'; cancelHold(); if (wasPointer) suppressClick = true; hideHint(); window.donomanaChrome.setMode(\'normal\'); return; }',
  '      holdRaf = requestAnimationFrame(tick);',
  '    })();',
  '  }',
  '  // mode を適用する(保存は setMode のみ)。起動時の normal では何も通知しない(既定を変えない)',
  '  function apply(mode, init){',
  '    if (!valid(mode)) mode = \'normal\';',
  '    var prev = current; current = mode;',
  '    wrapScan();',
  '    root.setAttribute(ATTR, mode);',
  '    items().forEach(function(el){ if (mode === \'hidden\') suspend(el); else resume(el); });',
  '    if (mode === \'hidden\') {',
  '      var panel = document.getElementById(\'donomanaA11yPanel\'), g = document.getElementById(\'donomanaA11yBtn\');',
  '      if (panel) { panel.style.display = \'none\'; panel.setAttribute(\'aria-hidden\', \'true\'); }',
  '      if (g) g.setAttribute(\'aria-expanded\', \'false\');',
  '      mark();',
  '    }',
  '    cancelHold(); hideHint();',
  '    if (prev !== mode && !(init && mode === \'normal\')) notify(mode, prev);',
  '  }',
  '  window.donomanaChrome = {',
  '    MODES: [\'normal\', \'thin\', \'hidden\'],',
  '    getMode: function(){ return current || readStored(); },',
  '    // 束5のUIとテストが使う入口。保存して適用する。未知の値は受け付けない',
  '    setMode: function(m){ if (!valid(m)) return false; try { localStorage.setItem(KEY, m); } catch (e) {} apply(m, false); return true; }',
  '  };',
  '  // 印のタップ: ヒントだけ出す(2秒長押しで戻る)。長押しで戻った直後のclickは何もしない',
  '  document.addEventListener(\'click\', function(e){',
  '    if (!onMark(e)) return;',
  '    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();',
  '    if (suppressClick) { suppressClick = false; return; }',
  '    if (current === \'hidden\') showHint();',
  '  }, true);',
  '  document.addEventListener(\'pointerdown\', function(e){',
  '    suppressClick = false;',
  '    if (current !== \'hidden\' || !onMark(e)) return;',
  '    if (e.pointerType === \'mouse\' && e.button !== 0) return;',
  '    startHold(\'pointer\', e.clientX, e.clientY);',
  '  }, true);',
  '  document.addEventListener(\'pointermove\', function(e){',
  '    if (holdSrc !== \'pointer\') return;',
  '    var dx = e.clientX - holdX, dy = e.clientY - holdY;',
  '    if (dx * dx + dy * dy > MOVE_TOL * MOVE_TOL) cancelHold();',
  '  }, true);',
  '  [\'pointerup\', \'pointercancel\'].forEach(function(t){ document.addEventListener(t, function(){ if (holdSrc === \'pointer\') cancelHold(); }, true); });',
  '  // iPad Safari のテキスト選択・コンテキストメニュー・ドラッグを起こさない',
  '  [\'contextmenu\', \'selectstart\', \'dragstart\'].forEach(function(t){ document.addEventListener(t, function(e){',
  '    if (current === \'hidden\' && onMark(e)) e.preventDefault();',
  '  }, true); });',
  '  // 束5: Esc キーを2秒押し続けても「ふつう」に戻る(キーボードだけの支援者向け)。「かくす」のときだけ働き、',
  '  // 教材側の Esc(モーダルを閉じる等)は妨げない(止めない・消さない)。window の捕捉段階で見るので、教材が document で止めても届く',
  '  window.addEventListener(\'keydown\', function(e){',
  '    if (current !== \'hidden\' || e.repeat || (e.key !== \'Escape\' && e.key !== \'Esc\')) return;',
  '    startHold(\'key\', 0, 0);',
  '  }, true);',
  '  window.addEventListener(\'keyup\', function(e){',
  '    if (holdSrc === \'key\' && (e.key === \'Escape\' || e.key === \'Esc\')) cancelHold();',
  '  }, true);',
  '  window.addEventListener(\'blur\', function(){ if (holdSrc) cancelHold(); });',
  '  document.addEventListener(\'visibilitychange\', function(){ if (document.hidden && holdSrc) cancelHold(); });',
  '  // 起動: 保存値を適用する(ホーム・ロック等のブロックはこの後ろに続くため、DOMContentLoadedで反映)',
  '  function boot(){ apply(readStored(), true); }',
  '  window.addEventListener(\'load\', wrapScan);',
  '  if (document.readyState === \'loading\') document.addEventListener(\'DOMContentLoaded\', boot); else boot();',
  '})();',
  '</script>',
  '<!-- /chrome-mode-engine -->'
].join('\n');

function buildA11yPanelHTML(includeSR, appFilename) {
  const proxy = SETTINGS_PROXY[appFilename] || null;

  const srSectionHTML = includeSR ? `
  <div style="font-size:12px;font-weight:700;color:#666;margin-bottom:6px;">🔊 選択・タップの読み上げ</div>
  <div style="display:flex;gap:6px;margin-bottom:14px;">
    <button data-a11y-sr="off" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">オフ</button>
    <button data-a11y-sr="on" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">オン</button>
  </div>` : '';

  const srScriptHTML = includeSR ? `
  var srEnabled = false;
  function speak(text){
    if (!srEnabled || !window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text.trim());
    u.lang = 'ja-JP'; u.rate = 0.95;
    window.speechSynthesis.speak(u);
  }
  function onGlobalSpeakClick(e){
    if (!srEnabled) return;
    if (e.target.closest('#donomanaA11yPanel, #donomanaA11yBtn')) return;
    var el = e.target.closest('button, a, [role="button"]');
    if (!el) return;
    var text = (el.getAttribute('aria-label') || el.textContent || '').trim();
    if (text) speak(text);
  }
  function applyScreenReader(enabled){
    srEnabled = enabled;
    mark('[data-a11y-sr]', 'a11ySr', enabled ? 'on' : 'off');
    localStorage.setItem(P + 'sr', enabled ? '1' : '0');
    if (enabled) {
      speak('読み上げ機能をオンにしました');
      document.addEventListener('click', onGlobalSpeakClick, true);
    } else {
      window.speechSynthesis && window.speechSynthesis.cancel();
      document.removeEventListener('click', onGlobalSpeakClick, true);
    }
  }` : '';

  const srWireHTML = includeSR
    ? `all('[data-a11y-sr]').forEach(function(b){ b.addEventListener('click', function(){
      applyScreenReader(b.dataset.a11ySr === 'on');
      donomanaAnnounceA11y(b.dataset.a11ySr === 'on' ? '読み上げ機能をオンにしました' : '読み上げ機能をオフにしました');
    }); });`
    : '';
  const srResetHTML = includeSR ? `applyScreenReader(false);` : '';
  const srRemoveHTML = includeSR ? `localStorage.removeItem(P + 'sr');` : '';
  const srRestoreHTML = includeSR ? `applyScreenReader(localStorage.getItem(P + 'sr') === '1');` : '';

  // 既存の独自設定ボタンへの橋渡し行(あるアプリのみ)
  const proxyRowHTML = proxy ? `
  <button id="donomanaSettingsProxy" style="width:100%;min-height:44px;display:flex;align-items:center;justify-content:center;padding:10px;margin-bottom:10px;border-radius:8px;border:2px solid #00A99D;background:#fff;color:#00857B;font-size:12px;font-weight:900;cursor:pointer;">${proxy.label}</button>` : '';
  // opacity:0だと非表示のままレイアウト上の幅・高さだけ残り、隣接要素との間に
  // 不自然な空白/白い帯ができるアプリはこちらでdisplay:noneにして詰める。
  // (hiragana-learn/katakana-app/suji-manabou: 横並びnav-tabsの1要素として存在
  //  shiritori2: 独自の上部バー.top-barの1要素として存在)
  // Phase M11.3-C: junban-miyou-appを追加。opacity:0+pointer-events:noneのみでは
  // ネイティブTab順序からも自アプリのSwitch Scan候補(isVisibleEnabled()は
  // display==='none'のみ判定し、opacityは見ない)からも除外されず、フォーカス可能・
  // 実質operableな「見えないボタン」が残っていた(#setBtnのkeyboard focus/Switch Scan
  // scan-focusが視覚的に何も無い位置に当たる不具合)。同じMulti-Input Pilotの
  // miru-hirogaru-app/mitsukete-touch-appと同じdisplay:none方式に揃えることで、
  // ネイティブTab順序・isVisibleEnabled()双方から自動的に除外される。
  // Phase M12-E: dotchiga-ii-appを追加。miru-hirogaru-app/mitsukete-touch-app/
  // junban-miyou-appと同じMulti-Input系アプリで、Switch Scan・Activity Tabs
  // 双方のネイティブTab順序からsettingsBtnを除外する必要がある点も同一。
  // Phase FISHING-APP-TIMING-SPEED-AND-LEARNING-RECORD-1: sakana-tsuriを追加。
  // #sakanaSettingsBtnはclass="scannable" data-scan="1"を持つ、自アプリの
  // Switch Scan候補の1つ(isVisibleEnabled()はdisplay==='none'のみ判定し、opacityは
  // 見ない、上のコメント参照)——opacity:0のままだとこのSetに入れていない他アプリと
  // 同じ「見えないのに実質operableなSwitch Scan候補」のバグを再現してしまうため、
  // 同じSwitch Scan系アプリのsawatte-hirogaru-appと同じdisplay:none方式に揃える。
  // Phase COMMON-A11Y-SETTINGS-PROXY-GAP-FIX-1: timetable-app(.tab-nav、gap:8pxの
  // 横並びflex) ・ongaku-app(.home-buttons、gap:14pxの縦並びflex)を追加。どちらも
  // 既存のhiragana-learn/katakana-app等(横並びnav-tabs)・shiritori2(.top-bar)と
  // 同じ「flexのgapを持つ並び、opacity:0ではその1要素分の空白/隙間が残る」構造。
  // timetable-appは加えて自アプリのSwitch Scan候補取得(.tab-btn、offsetParent
  // ===nullのみで判定)がopacityを見ないため、display:noneでなければ「見えないのに
  // 実質operableな」既知バグ(上のPhase M11.3-C等のコメント参照)を再現してしまう。
  const hideWithDisplayNone = new Set(['hiragana-learn', 'katakana-app', 'suji-manabou', 'shiritori2', 'kurabeyou-app', 'katachi-awase-app', 'miru-hirogaru-app', 'mitsukete-touch-app', 'junban-miyou-app', 'dotchiga-ii-app', 'sawatte-hirogaru-app', 'sakana-tsuri', 'timetable-app', 'ongaku-app']);
  const proxyHideDecl = hideWithDisplayNone.has(appFilename)
    ? 'display:none !important;pointer-events:none !important;'
    : 'opacity:0 !important;pointer-events:none !important;';
  const proxyHideCSS = proxy ? `<style>${proxy.selector}{${proxyHideDecl}}</style>` : '';
  // Phase AUDIT-35-FIX-1E: opacity:0(hideWithDisplayNone非対象アプリ)はoriginalを視覚的に
  // 隠しclickも塞ぐが、ネイティブkeyboard Tab順序からもaccessibility treeからも除外しない
  // (display:none/visibility:hidden/tabindex=-1のみがそれを行う)。この結果、画面上どこにも
  // 見えないボタンにTabが一瞬止まり、Enterで設定が開いてしまう「幽霊フォーカス」と、
  // スクリーンリーダーへの重複した「設定」露出が発生していた(全35アプリ横断監査で20/31
  // アプリが実機影響ありと確認、AUDIT-35-FIX-1D調査より)。display:noneへの統一は、まさに
  // display:noneが選ばれなかった理由(隣接要素間の不自然な空白/白い帯)を21アプリへ
  // 再導入するリスクがあるため採らず、tabindex=-1+aria-hiddenのみを追加する最小修正とする。
  // tabindex=-1はscript経由のfocus()/click()を妨げない(下のoriginal.focus()呼び出しは
  // 影響を受けない、実ブラウザで確認済み)。hideWithDisplayNone側は既にネイティブに
  // 除外されているため対象外とする(重複適用を避ける)。
  const proxyHardenFocusHTML = (proxy && !hideWithDisplayNone.has(appFilename)) ? `
  document.querySelectorAll(${JSON.stringify(proxy.selector)}).forEach(function(el){
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
  });` : '';
  const proxyScriptHTML = proxy ? `${proxyHardenFocusHTML}
  var proxyBtn = document.getElementById('donomanaSettingsProxy');
  if (proxyBtn) {
    // フォーカス可能条件の最小十分セット(Phase16.44-C横断調査で導出、Phase16.45-Bでdisplay/opacity判定を追加):
    // 接続済み・disabledでない・tabIndex!==-1・hidden属性/祖先なし・inert配下でない・
    // クライアント矩形を持つ・display:noneでない・visibility:hidden/collapseでない・opacity:0でない。
    // pointer-events:noneはキーボードフォーカス可否と一致しないため判定条件に含めない。
    function donomanaIsFocusable(el){
      if (!el || !el.isConnected || el.disabled || el.tabIndex === -1) return false;
      if (el.hasAttribute('hidden') || el.closest('[hidden]') || el.closest('[inert]')) return false;
      if (el.getClientRects().length === 0) return false;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
      if (Number.parseFloat(cs.opacity) === 0) return false;
      return true;
    }
    function donomanaFirstFocusable(root){
      if (!root) return null;
      var cands = root.querySelectorAll('button, input, select, textarea, a[href], [tabindex]');
      for (var i = 0; i < cands.length; i++) { if (donomanaIsFocusable(cands[i])) return cands[i]; }
      return null;
    }
    proxyBtn.addEventListener('click', function(e){
      // 実際のクリックイベントがこのままdocumentまでバブリングすると、
      // アプリ側の「パネル外をクリックしたら閉じる」処理が、いま開いたばかりの
      // 設定パネルを"外側クリック"と誤認してすぐ閉じてしまう(反応しないように見えるバグの原因)。
      // これを防ぐため、実クリックの伝播はここで止める。
      e.stopPropagation();
      var candidates = Array.from(document.querySelectorAll(${JSON.stringify(proxy.selector)}));
      // 複数該当する場合、実際に表示されている（offsetParentがnullでない）ものを優先
      var original = candidates.find(function(el){ return el.offsetParent !== null; }) || candidates[0];
      panel.style.display = 'none';
      btn.setAttribute('aria-expanded', 'false');
      panel.setAttribute('aria-hidden', 'true');
      if (!original) return;
      // Phase16.45-A: 上のpanel非表示により、フォーカス中だった#donomanaSettingsProxyの祖先が
      // display:noneになる。ブラウザは非同期にfocusout(relatedTarget=null)を発生させdocument.body
      // へフォーカスを落とす(Phase16.43調査で確認した既存の構造的バグ)。originalへ明示的にfocusして
      // からclickすることで大半のアプリではこれを未然に防げるが、original自身がdisplay:none等で
      // フォーカス不能なアプリも存在するため(Phase16.44-C調査)、その場合に備えたfallbackも用意する。
      var controlsId = original.getAttribute('aria-controls');
      var beforeVisible = null;
      if (!controlsId) {
        // aria-controlsが無いアプリ向け: クリック前の可視要素集合を保存し、
        // fallback時にクリック後との差分(新たに可視化された要素)を求める。
        beforeVisible = new Set();
        document.querySelectorAll('body *').forEach(function(el){
          if (el.getClientRects().length > 0) beforeVisible.add(el);
        });
      }
      original.focus();
      original.click();
      // BODYへ落ちた場合に加え、original.focus()自体は成功しているがoriginalがgenerate.jsにより
      // 恒常的にopacity:0/display:noneで隠されているため、キーボード操作者から見て不可視なフォーカス
      // (例: time-timerの#settingsToggle)が残るケースも救済する(Phase16.45-B)。アプリ独自のfocus処理が
      // 既にoriginal以外の要素へ移動させている場合はここで何もしない(既存の独自focus処理を壊さないため)。
      // janken-app/register-app等、自前で約50ms後にfocusを移すアプリより十分後の100msで判定する。
      setTimeout(function(){
        var active = document.activeElement;
        var needsFallback = (active === document.body) || (active === original && !donomanaIsFocusable(original));
        if (!needsFallback) return;
        var target = null;
        if (controlsId) {
          target = donomanaFirstFocusable(document.getElementById(controlsId));
        } else {
          var newly = [];
          document.querySelectorAll('body *').forEach(function(el){
            if (el.getClientRects().length > 0 && !beforeVisible.has(el)) newly.push(el);
          });
          for (var i = 0; i < newly.length; i++) {
            if (/^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(newly[i].tagName) && donomanaIsFocusable(newly[i])) { target = newly[i]; break; }
          }
        }
        if (target) target.focus();
      }, 100);
    });
  }` : '';

  return `<!-- a11y-panel: 自動挿入 (generate.js) -->
${CHROME_MODE_HEAD_HTML}
${proxyHideCSS}
<style>#donomanaA11yBtn:focus-visible,#donomanaA11yPanel button:focus-visible{outline:3px solid #00A99D;outline-offset:2px;}</style>
<button id="donomanaA11yBtn" data-donomana-chrome="settings" class="scannable" data-scan="1" aria-label="アクセシビリティ設定" aria-expanded="false" aria-controls="donomanaA11yPanel" title="アクセシビリティ設定" style="position:fixed;bottom:16px;right:16px;z-index:99998;width:48px;height:48px;border-radius:50%;border:none;background:#00A99D;color:#fff;font-size:22px;cursor:pointer;box-shadow:0 3px 12px rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center;">⚙</button>
<div id="donomanaA11yPanel" role="dialog" aria-label="アクセシビリティ設定" aria-hidden="true" style="display:none;position:fixed;bottom:76px;right:16px;z-index:99998;background:#fff;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,0.25);padding:18px;width:260px;max-width:calc(100vw - 32px);max-height:calc(100vh - 192px);overflow-y:auto;font-family:'Noto Sans JP',sans-serif;">
  <div style="font-weight:900;font-size:14px;margin-bottom:12px;color:#333;">⚙ アクセシビリティ設定</div>${proxyRowHTML}
  <div style="font-size:12px;font-weight:700;color:#666;margin-bottom:6px;">🎨 表示モード</div>
  <div style="display:flex;gap:6px;margin-bottom:14px;">
    <button data-a11y-contrast="normal" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">通常</button>
    <button data-a11y-contrast="hc" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">ハイコントラスト</button>
  </div>
  <div style="font-size:12px;font-weight:700;color:#666;margin-bottom:6px;">🔤 文字の大きさ</div>
  <div style="display:flex;gap:6px;margin-bottom:14px;">
    <button data-a11y-font="normal" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">標準</button>
    <button data-a11y-font="large" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">大</button>
    <button data-a11y-font="xlarge" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">特大</button>
  </div>
  <div id="donomanaChromeRow" role="group" aria-label="がめんの ボタン">
  <div style="font-size:12px;font-weight:700;color:#666;margin-bottom:6px;">🔘 がめんの ボタン</div>
  <div style="display:flex;gap:6px;margin-bottom:14px;">
    <button data-a11y-chrome="normal" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">ふつう</button>
    <button data-a11y-chrome="thin" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">うすく</button>
    <button data-a11y-chrome="hidden" style="flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 4px;border-radius:8px;border:2px solid #ddd;background:#fff;font-size:12px;font-weight:700;cursor:pointer;">かくす</button>
  </div>
  </div>${srSectionHTML}
  <button id="donomanaA11yReset" style="width:100%;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px;border-radius:8px;border:none;background:#f0f0f0;color:#333;font-size:12px;font-weight:900;cursor:pointer;">↺ すべてリセット</button>
</div>
<div id="donomanaA11yStatus" role="status" aria-live="polite" aria-atomic="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;padding:0;margin:-1px;"></div>
<script>
(function(){
  var P = 'donomana-a11y-';
  function all(sel){return document.querySelectorAll(sel);}
  function mark(sel, dataAttr, value){
    all(sel).forEach(function(b){
      var on = b.dataset[dataAttr] === value;
      b.style.background = on ? '#00A99D' : '#fff';
      b.style.color = on ? '#fff' : '#333';
      b.style.borderColor = on ? '#00A99D' : '#ddd';
    });
  }
  var donomanaAnnounceA11yTimer = null;
  function donomanaAnnounceA11y(msg){
    var live = document.getElementById('donomanaA11yStatus');
    if (!live) return;
    clearTimeout(donomanaAnnounceA11yTimer);
    live.textContent = '';
    donomanaAnnounceA11yTimer = setTimeout(function(){ live.textContent = msg; }, 50);
  }
  function applyContrast(mode){
    // 背景を黒・文字を白に反転する方式(弱視・色覚特性のある方向けに、
    // 単純なコントラスト強調より確実に見やすくなるため)
    document.documentElement.style.filter = (mode === 'hc') ? 'invert(1) hue-rotate(180deg)' : '';
    mark('[data-a11y-contrast]', 'a11yContrast', mode);
    localStorage.setItem(P + 'contrast', mode);
  }
  function applyFont(size){
    var zoomMap = { normal: '', large: '125%', xlarge: '150%' };
    document.body.style.zoom = zoomMap[size] || '';
    // 束5: 文字を大きくすると画面ごと拡大されるため、パネルの上限(高さ・幅)を倍率で割り、右上の固定ボタンにかからず、画面からはみ出さないようにする
    var z = { normal: 1, large: 1.25, xlarge: 1.5 }[size] || 1, pn = document.getElementById('donomanaA11yPanel');
    if (pn) { pn.style.maxHeight = 'calc((100vh - 8px) / ' + z + ' - 184px)'; pn.style.maxWidth = 'calc(100vw / ' + z + ' - 32px)'; }
    mark('[data-a11y-font]', 'a11yFont', size);
    localStorage.setItem(P + 'font', size);
  }
  // 束5: 「がめんの ボタン」(周辺ボタンの3段階)。保存と適用は束1のエンジン(window.donomanaChrome)が行う
  function chromeMode(){
    if (window.donomanaChrome && window.donomanaChrome.getMode) return window.donomanaChrome.getMode();
    var m = null; try { m = localStorage.getItem(P + 'chrome'); } catch (e) {}
    return (m === 'thin' || m === 'hidden') ? m : 'normal';
  }
  function markChrome(){ mark('[data-a11y-chrome]', 'a11yChrome', chromeMode()); }
  function resetChrome(){
    if (window.donomanaChrome) window.donomanaChrome.setMode('normal');
    try { localStorage.removeItem(P + 'chrome'); } catch (e) {}
    markChrome();
  }
  document.addEventListener('donomana:chrome-change', markChrome);
  ${srScriptHTML}
  document.addEventListener('DOMContentLoaded', function(){
    var btn = document.getElementById('donomanaA11yBtn');
    var panel = document.getElementById('donomanaA11yPanel');
    if (!btn || !panel) return;
    // WCAG-JIS-A11Y-PANEL-STRICT-CONTAINMENT-GLOBAL-1A: 共通A11yパネル自体のkeyboard
    // behavior用helper(donomana-a11y-panel-keyboard-contract-v1_0.md準拠)。
    // window経由で公開し、各アプリ固有スクリプト(Pilot対象)から呼び出せるようにする。
    // 定義自体は全35アプリへ共通反映されるが、実際にTab/Shift+Tabのcontainmentを
    // 発火させる(trapA11yPanelFocusを呼び出す)かどうかはPilotアプリ側の個別実装に
    // 委ねる(helperの存在とfeature activationを分離、Non-Pilotアプリの挙動は不変)。
    function donomanaA11yElFocusable(el){
      if (!el || el.disabled) return false;
      if (el.hasAttribute('hidden')) return false;
      if (el.getClientRects().length === 0) return false;
      var cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    }
    function getA11yPanelFocusables(panelEl){
      return Array.prototype.filter.call(
        panelEl.querySelectorAll('button,input,select,textarea,a[href],[tabindex]'),
        donomanaA11yElFocusable
      );
    }
    function trapA11yPanelFocus(e){
      if (e.key !== 'Tab' || panel.style.display !== 'block') return false;
      var items = getA11yPanelFocusables(panel);
      if (!items.length) return false;
      var first = items[0], last = items[items.length - 1];
      var active = document.activeElement;
      var inPanel = items.indexOf(active) !== -1;
      if (e.shiftKey) {
        if (!inPanel || active === first) { e.preventDefault(); last.focus(); }
      } else {
        if (!inPanel || active === last) { e.preventDefault(); first.focus(); }
      }
      return true;
    }
    function restoreA11yPanelFocus(){
      if (donomanaA11yElFocusable(btn)) btn.focus();
    }
    window.getA11yPanelFocusables = getA11yPanelFocusables;
    window.trapA11yPanelFocus = trapA11yPanelFocus;
    window.restoreA11yPanelFocus = restoreA11yPanelFocus;
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      var open = panel.style.display === 'block';
      panel.style.display = open ? 'none' : 'block';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      panel.setAttribute('aria-hidden', open ? 'true' : 'false');
    });
    document.addEventListener('click', function(e){
      if (!panel.contains(e.target) && e.target !== btn) {
        panel.style.display = 'none';
        btn.setAttribute('aria-expanded', 'false');
        panel.setAttribute('aria-hidden', 'true');
      }
    });
    document.addEventListener('keydown', function(e){
      // WCAG-JIS-A11Y-PANEL-STRICT-CONTAINMENT-GLOBAL-1A: 旧btn.click()による
      // 合成クリックはbtn自体へfocusを移動させないため、Panel内部(opener以外)に
      // focusがある状態でEscapeを押すとdocument.activeElementがBODYへ落ちる
      // (mogura-tatakiで実機確認済み、共通層コードが原因の35アプリ共通の構造的
      // リスク)。close処理を直接実行したうえでrestoreA11yPanelFocus()により
      // openerへ明示的にfocusを戻す。
      if (e.key === 'Escape' && panel.style.display === 'block') {
        panel.style.display = 'none';
        btn.setAttribute('aria-expanded', 'false');
        panel.setAttribute('aria-hidden', 'true');
        restoreA11yPanelFocus();
      }
    });
    all('[data-a11y-contrast]').forEach(function(b){ b.addEventListener('click', function(){
      applyContrast(b.dataset.a11yContrast);
      donomanaAnnounceA11y(b.dataset.a11yContrast === 'hc' ? 'ハイコントラストをオンにしました' : 'ハイコントラストをオフにしました');
    }); });
    all('[data-a11y-font]').forEach(function(b){ b.addEventListener('click', function(){
      applyFont(b.dataset.a11yFont);
      donomanaAnnounceA11y('文字の大きさを' + ({normal:'標準',large:'大',xlarge:'特大'}[b.dataset.a11yFont] || '標準') + 'にしました');
    }); });
    all('[data-a11y-chrome]').forEach(function(b){ b.addEventListener('click', function(){
      var m = b.dataset.a11yChrome;
      if (window.donomanaChrome) window.donomanaChrome.setMode(m);
      markChrome();
      donomanaAnnounceA11y(m === 'hidden' ? 'がめんの ボタンをかくしました。みぎしたの しるしを 2びょう おしつづけると もどります' : (m === 'thin' ? 'がめんの ボタンをうすくしました' : 'がめんの ボタンをふつうにしました'));
    }); });
    ${srWireHTML}
    ${proxyScriptHTML}
    var resetBtn = document.getElementById('donomanaA11yReset');
    if (resetBtn) resetBtn.addEventListener('click', function(){
      applyContrast('normal'); applyFont('normal'); ${srResetHTML} resetChrome();
      localStorage.removeItem(P + 'contrast'); localStorage.removeItem(P + 'font'); ${srRemoveHTML}
      donomanaAnnounceA11y('設定をリセットしました');
    });
    applyContrast(localStorage.getItem(P + 'contrast') || 'normal');
    applyFont(localStorage.getItem(P + 'font') || 'normal');
    markChrome();
    ${srRestoreHTML}
  });
})();
</script>
${CHROME_MODE_ENGINE_HTML}
<!-- /a11y-panel -->`;
}

// アプリごとに必要なボタンだけを含んだHTML/JSブロックを生成する
function buildLockFsHTML(needFs, needLock) {
  if (!needFs && !needLock) return null;
  const buttons = [];
  if (needLock) {
    buttons.push('<button id="donomanaLockBtn" data-donomana-chrome="lock" class="scannable" data-scan="1" aria-label="がめんをロック" title="がめんをロック（画面がうしろに戻るのをふせぎます）" style="min-width:44px;min-height:44px;border-radius:50%;border:none;background:rgba(255,255,255,0.92);font-size:18px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.2);display:flex;align-items:center;justify-content:center;">🔓</button>');
  }
  if (needFs) {
    buttons.push('<button id="donomanaFsBtn" data-donomana-chrome="fs" class="scannable" data-scan="1" aria-label="全画面表示" title="全画面表示" style="min-width:44px;min-height:44px;border-radius:50%;border:none;background:rgba(255,255,255,0.92);font-size:18px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.2);display:flex;align-items:center;justify-content:center;">⛶</button>');
  }
  const toastHTML = needLock
    ? '<div id="donomanaLockToast" role="alert" aria-live="assertive" style="position:fixed;top:112px;left:50%;transform:translateX(-50%) translateY(-10px);background:#c0392b;color:#fff;font-size:14px;font-weight:700;padding:10px 20px;border-radius:40px;box-shadow:0 4px 24px rgba(0,0,0,.35);opacity:0;pointer-events:none;transition:opacity .25s,transform .25s;z-index:100000;white-space:nowrap;"></div>'
    : '';
  return [
    '<!-- lock-fs-btn: 自動挿入 (generate.js) -->',
    '<style>#donomanaLockBtn:focus-visible,#donomanaFsBtn:focus-visible{outline:3px solid #00A99D;outline-offset:2px;}</style>',
    `<div style="position:fixed;top:64px;right:12px;z-index:99999;display:flex;gap:8px;">`,
    `  ${buttons.join('\n  ')}`,
    `</div>`,
    toastHTML,
    `<script>
(function(){
  var locked=false, toastTimer=null;
  function toast(msg){
    var el=document.getElementById('donomanaLockToast');
    if(!el)return;
    el.textContent=msg;
    el.style.opacity='1'; el.style.transform='translateX(-50%) translateY(0)';
    clearTimeout(toastTimer);
    toastTimer=setTimeout(function(){el.style.opacity='0';el.style.transform='translateX(-50%) translateY(-10px)';},2200);
  }
  function setLock(on){
    locked=on;
    if(on)document.documentElement.setAttribute('data-donomana-lock','on');else document.documentElement.removeAttribute('data-donomana-lock'); /* 束3: ロック信号 */
    var btn=document.getElementById('donomanaLockBtn');
    if(btn){
      btn.textContent=on?'🔒':'🔓';
      btn.style.background=on?'rgba(255,80,80,0.92)':'rgba(255,255,255,0.92)';
      btn.setAttribute('aria-label',on?'ロックちゅう（タップでかいじょ）':'がめんをロック');
    }
    if(on){
      history.pushState({donomanaLocked:true},'');
      history.pushState({donomanaLocked:true},'');
      toast('🔒 がめんをロックしたよ');
    } else {
      toast('🔓 ロックをかいじょしたよ');
    }
  }
  window.addEventListener('popstate',function(){
    if(locked){history.pushState({donomanaLocked:true},'');toast('🔒 まえの がめんには もどれないよ');}
  });
  window.addEventListener('beforeunload',function(e){
    if(locked){e.preventDefault();e.returnValue='';}
  });
  document.addEventListener('DOMContentLoaded',function(){
    var lockBtn=document.getElementById('donomanaLockBtn');
    if(lockBtn)lockBtn.addEventListener('click',function(){setLock(!locked);});
    var homeBtn=document.getElementById('donomanaHomeBtn');
    if(homeBtn){
      homeBtn.addEventListener('click',function(e){
        if(locked){e.preventDefault();toast('🔒 まえの がめんには もどれないよ');}
      });
    }
    var fsBtn=document.getElementById('donomanaFsBtn');
    function inFS(){return !!(document.fullscreenElement||document.webkitFullscreenElement||document.mozFullScreenElement);}
    function updateFsBtn(){if(fsBtn){fsBtn.textContent=inFS()?'⊡':'⛶';fsBtn.setAttribute('aria-label',inFS()?'全画面を解除':'全画面表示');}}
    ['fullscreenchange','webkitfullscreenchange','mozfullscreenchange'].forEach(function(ev){document.addEventListener(ev,updateFsBtn);});
    if(fsBtn)fsBtn.addEventListener('click',function(){
      if(!inFS()){
        var el=document.documentElement;
        var req=el.requestFullscreen||el.webkitRequestFullscreen||el.mozRequestFullScreen;
        if(req)req.call(el);
      } else {
        var ex=document.exitFullscreen||document.webkitExitFullscreen||document.mozCancelFullScreen;
        if(ex)ex.call(document);
      }
    });
  });
})();
</script>`,
    '<!-- /lock-fs-btn -->'
  ].join('\n');
}

// Announcement共通ヘルパー: アプリ固有の状態通知(操作結果・スコア更新等)を
// 汎用的にスクリーンリーダーへ伝えるための window.donomanaAnnounce() を提供する。
// donomanaAnnounceA11y() (a11yパネル専用・非公開) とは別に、polite/assertive
// それぞれ独立したlive regionとタイマーを持つ。除外リストは設けず全アプリへ配布する。
function buildAnnounceHelperHTML() {
  return [
    '<!-- announce-helper: 自動挿入 (generate.js) -->',
    '<div id="donomanaAnnouncePolite" role="status" aria-live="polite" aria-atomic="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;padding:0;margin:-1px;"></div>',
    '<div id="donomanaAnnounceAssertive" role="alert" aria-live="assertive" aria-atomic="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;padding:0;margin:-1px;"></div>',
    `<script>
(function(){
  if (window.donomanaAnnounce) return;
  var politeTimer = null, assertiveTimer = null;
  function donomanaAnnounce(message, options){
    if (typeof message !== 'string') return;
    if (message.trim() === '') return;
    var opts = options || {};
    var priority = (opts.priority === 'assertive') ? 'assertive' : 'polite';
    var clearDelay = (typeof opts.clearDelay === 'number' && Number.isFinite(opts.clearDelay) && opts.clearDelay >= 0) ? opts.clearDelay : 50;
    var elId = (priority === 'assertive') ? 'donomanaAnnounceAssertive' : 'donomanaAnnouncePolite';
    var live = document.getElementById(elId);
    if (!live) return;
    if (priority === 'assertive') { clearTimeout(assertiveTimer); } else { clearTimeout(politeTimer); }
    live.textContent = '';
    var timer = setTimeout(function(){ live.textContent = message; }, clearDelay);
    if (priority === 'assertive') { assertiveTimer = timer; } else { politeTimer = timer; }
  }
  window.donomanaAnnounce = donomanaAnnounce;
})();
</script>`,
    '<!-- /announce-helper -->'
  ].join('\n');
}

// Design Token専用ブロック: Design System 3.0(Phase17.2-A)で確定したToken定義を配布する。
// :root の変数定義と、OS設定に連動するprefers-reduced-motionのみであり、
// 通常表示に影響する汎用セレクタは含めない(既存29アプリの見た目・動作は変更しない)。
// 各アプリのCSSが これらの変数を参照するよう書き換える作業はPhase17.3-Aの対象外(Token配布のみ)。
// 影(--dm-shadow-*)はDesign System 9.9.1ログ#5により引き続き対象外とする。
// フォントファミリーTokenはPhase17.3-Aでは追加しない(サイズ・行間Tokenのみ)。
function buildDesignTokensHTML() {
  return [
    '<!-- design-tokens: 自動挿入 (generate.js) -->',
    '<style>',
    ':root{',
    '  --dm-radius-sm:5px;',
    '  --dm-radius-md:9px;',
    '  --dm-radius-pill:999px;',
    '  --dm-radius-circle:50%;',
    '  --dm-focus-width:3px;',
    '  --dm-focus-color:#00A99D;',
    '  --dm-focus-offset:2px;',
    '  --dm-color-primary:#00A99D;',
    '  --dm-color-primary-dark:#00857B;',
    '  --dm-color-accent:#F5A623;',
    '  --dm-color-info:#4A8FD9;',
    '  --dm-color-danger:#EE6C7C;',
    '  --dm-color-danger-text:#BA5461;',
    '  --dm-color-surface:#FFFFFF;',
    '  --dm-color-soft:#F6F9FA;',
    '  --dm-color-border:#EDF1F0;',
    '  --dm-color-ink:#3B4A54;',
    '  --dm-color-sub:#5E6D78;',
    '  --dm-color-bg:#FFFFFF;',
    '  --dm-space-1:4px;',
    '  --dm-space-2:8px;',
    '  --dm-space-3:12px;',
    '  --dm-space-4:16px;',
    '  --dm-space-5:20px;',
    '  --dm-space-6:24px;',
    '  --dm-space-7:32px;',
    '  --dm-space-8:48px;',
    '  --dm-space-9:64px;',
    '  --dm-duration-fast:150ms;',
    '  --dm-duration-base:250ms;',
    '  --dm-easing-standard:ease;',
    '  --dm-font-size-display:2rem;',
    '  --dm-font-size-heading:1.5rem;',
    '  --dm-font-size-subheading:1.25rem;',
    '  --dm-font-size-body:1.0625rem;',
    '  --dm-font-size-body-kid:1.5rem;',
    '  --dm-font-size-caption:0.8125rem;',
    '  --dm-line-height-heading:1.4;',
    '  --dm-line-height-body:1.7;',
    '  --dm-line-height-body-kid:1.8;',
    '  --dm-line-height-caption:1.6;',
    '}',
    '@media (prefers-reduced-motion: reduce){',
    '  *,*::before,*::after{',
    '    animation-duration:0.01ms !important;',
    '    animation-iteration-count:1 !important;',
    '    transition-duration:0.01ms !important;',
    '    scroll-behavior:auto !important;',
    '  }',
    '}',
    '</style>',
    '<!-- /design-tokens -->'
  ].join('\n');
}

// ============================================================
//  Donomana Gaze Foundation (Phase M11.4-A PoC)
//  ・docs/design-system/donomana-gaze-accessibility-standard-v1_0.md §33.3の
//    SAFE TO SHARE分類のみを対象とする(定数・純粋関数・CSS)。
//  ・SHARE WITH OPTIONS（hitTestGazeTargets等）・KEEP LOCAL（gaze tick状態機械・
//    canonical/transient state・activation function等）は対象外。各アプリの
//    手書きコードに残す(§33.4の設計方針どおり、Switch Scan helper6と同じく
//    「契約は揃えるが実装は手書きを維持する」領域)。
//  ・対象アプリはGAZE_SHARED_FOUNDATION_APPSに明示登録した場合のみ(全アプリ
//    一括適用はしない。Phase M11.4-Aはmitsukete-touch-appのみ)。
// ============================================================
const GAZE_SHARED_FOUNDATION_APPS = new Set(['mitsukete-touch-app', 'junban-miyou-app', 'miru-hirogaru-app', 'kurabeyou-app', 'katachi-awase-app', 'kimochi-board', 'cashless-app']);

function buildGazeSharedFoundationCSSHTML() {
  return [
    '<!-- gaze-shared-css: 自動挿入 (generate.js) -->',
    '<style>',
    '  .stepper-btn { min-width: 44px; min-height: 44px; border-radius: var(--dm-radius-md,9px); border: 2px solid var(--dm-color-border,#EDF1F0); background: #fff; font-size: 1.125rem; font-weight: 700; cursor: pointer; }',
    '  .stepper-btn:focus-visible { outline: var(--dm-focus-width,3px) solid var(--dm-focus-color,#00A99D); outline-offset: 2px; }',
    '  .stepper-val { min-width: 4.2em; text-align: center; font-size: 0.9375rem; font-weight: 700; }',
    '</style>',
    '<!-- /gaze-shared-css -->'
  ].join('\n');
}

function buildGazeSharedFoundationJSHTML() {
  return [
    '<!-- gaze-shared-js: 自動挿入 (generate.js) -->',
    '<script>',
    '/* Donomana Gaze Foundation (Phase M11.4-A/B) — SAFE TO SHARE constants and',
    '   pure helper functions common to Gaze Accessibility Standard v1.0',
    '   implementations (docs/design-system/donomana-gaze-accessibility-standard-v1_0.md',
    '   §33.3/§34/§35). Auto-injected by generate.js — edit generate.js\'s',
    '   buildGazeSharedFoundationJSHTML() instead of this block directly. */',
    'var DWELL_MIN_MS = 300, DWELL_MAX_MS = 3000, DWELL_STEP_MS = 100;               // §8.2',
    'var ENTRY_DELAY_MIN_MS = 0, ENTRY_DELAY_MAX_MS = 500, ENTRY_DELAY_STEP_MS = 50;  // §9.3',
    'var COOLDOWN_MIN_MS = 300, COOLDOWN_MAX_MS = 3000, COOLDOWN_STEP_MS = 100;       // §10',
    'var TARGET_SCALE_STANDARD = 100, TARGET_SCALE_LARGE = 150;                      // §12.3',
    'var MOTION_SLOW_FACTOR = 1.4;                                                   // §14.2',
    'function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }',
    'function effMs(baseMs) { return (motionSpeedLevel === \'slow\') ? Math.round(baseMs * MOTION_SLOW_FACTOR) : baseMs; }',
    'function formatSecondsLabel(ms) { return (ms / 1000).toFixed(1) + \'秒\'; }',
    'function wireStepper(minusId, plusId, valId, get, set, min, max, step, format) {',
    '  var valEl = document.getElementById(valId);',
    '  function refresh() { valEl.textContent = format(get()); }',
    '  document.getElementById(minusId).addEventListener(\'click\', function() { set(clamp(get() - step, min, max)); refresh(); saveSettings(); });',
    '  document.getElementById(plusId).addEventListener(\'click\', function() { set(clamp(get() + step, min, max)); refresh(); saveSettings(); });',
    '  refresh();',
    '  return refresh;',
    '}',
    '// hitTestGazeTargets: upgraded from SHARE WITH OPTIONS to SAFE TO SHARE in',
    '// Phase M11.4-B after confirming byte-identical bodies across all 3 Pilot',
    '// apps (§35.2). options: { scale: <percent, default 100>, erosion: <px,',
    '// default 0> }. Call sites (KEEP LOCAL, per-app gaze-tick code) assemble',
    '// and pass these from their own gazeTargetScalePct/targetSpacingWide state;',
    '// miru-hirogaru never passes erosion (its spacing uses CSS gap instead),',
    '// which this default cleanly reproduces without any app-specific branch here.',
    'function hitTestGazeTargets(x, y, targets, options) {',
    '  var opts = options || {};',
    '  var scalePct = (typeof opts.scale === \'number\') ? opts.scale : 100;',
    '  var erosionPx = (typeof opts.erosion === \'number\') ? opts.erosion : 0;',
    '  if (scalePct <= 100 && erosionPx <= 0) {',
    '    var el = document.elementFromPoint(x, y);',
    '    if (!el) return null;',
    '    for (var i = 0; i < targets.length; i++) { if (targets[i] === el || targets[i].contains(el)) return targets[i]; }',
    '    return null;',
    '  }',
    '  var scale = scalePct / 100;',
    '  var best = null, bestArea = Infinity;',
    '  for (var j = 0; j < targets.length; j++) {',
    '    var r = targets[j].getBoundingClientRect();',
    '    var padX = Math.max(0, (r.width * (scale - 1) / 2) - erosionPx);',
    '    var padY = Math.max(0, (r.height * (scale - 1) / 2) - erosionPx);',
    '    if (x >= r.left - padX && x <= r.right + padX && y >= r.top - padY && y <= r.bottom + padY) {',
    '      var area = r.width * r.height;',
    '      if (area < bestArea) { bestArea = area; best = targets[j]; }',
    '    }',
    '  }',
    '  return best;',
    '}',
    '</script>',
    '<!-- /gaze-shared-js -->'
  ].join('\n');
}

function injectGazeSharedFoundationToAppHtmls(apps) {
  const cssStartMark = '<!-- gaze-shared-css: 自動挿入 (generate.js) -->';
  const cssEndMark   = '<!-- /gaze-shared-css -->';
  const jsStartMark  = '<!-- gaze-shared-js: 自動挿入 (generate.js) -->';
  const jsEndMark    = '<!-- /gaze-shared-js -->';
  const cssBlock = buildGazeSharedFoundationCSSHTML();
  const jsBlock  = buildGazeSharedFoundationJSHTML();
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    if (!GAZE_SHARED_FOUNDATION_APPS.has(app.filename)) continue;
    const fname = `${app.filename}.html`;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      let html = original;

      // CSS: 既存マーカーがあれば差し替え、なければ</title>直後(design-tokensの直前)に挿入
      const cssStartIdx = html.indexOf(cssStartMark);
      if (cssStartIdx !== -1) {
        const cssEndIdx = html.indexOf(cssEndMark, cssStartIdx);
        if (cssEndIdx !== -1) html = html.slice(0, cssStartIdx) + cssBlock + html.slice(cssEndIdx + cssEndMark.length);
      } else {
        const titleEnd = html.indexOf('</title>');
        const headMatch = html.match(/<head[^>]*>/);
        const insertAt = titleEnd !== -1 ? titleEnd + '</title>'.length
                       : headMatch ? headMatch.index + headMatch[0].length : -1;
        if (insertAt !== -1) html = html.slice(0, insertAt) + '\n' + cssBlock + html.slice(insertAt);
      }

      // JS: 既存マーカーがあれば差し替え、なければアプリ本体script直前に挿入
      // -- wireStepper()等はアプリ本体scriptのトップレベルで即時呼び出されるため、
      //    このscriptタグは必ずアプリ本体scriptより前に置く必要がある。
      //    アンカーは</main>ではなくファイル内最後の<script>タグの直前とする
      //    (Phase M11.4-B判明: junban-miyou-app.htmlは<main>を持たず
      //    <div class="app">を使うため</main>アンカーが不成立。lock-fs-btn/
      //    home-btn/announce-helper/a11y-panel等の共通chrome scriptは全アプリで
      //    アプリ本体scriptより前に位置するため、「最後の<script>タグ」は
      //    <main>の有無によらずアプリ本体scriptを指す)。
      const jsStartIdx = html.indexOf(jsStartMark);
      if (jsStartIdx !== -1) {
        const jsEndIdx = html.indexOf(jsEndMark, jsStartIdx);
        if (jsEndIdx !== -1) html = html.slice(0, jsStartIdx) + jsBlock + html.slice(jsEndIdx + jsEndMark.length);
      } else {
        const lastScriptIdx = html.lastIndexOf('<script>');
        if (lastScriptIdx !== -1) {
          const insertAt = lastScriptIdx;
          html = html.slice(0, insertAt) + jsBlock + '\n' + html.slice(insertAt);
        }
      }

      if (html !== original) {
        fs.writeFileSync(filePath, html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname}`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n👁 Gaze Shared Foundation挿入(PoC対象アプリのみ): ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0) log.forEach(l => console.log(l));
}

// ============================================================
//  Donomana Learning Record Foundation (Phase T5-B PoC)
//  ・docs/design-system/donomana-learning-record-standard-v1_0.md の
//    Storage API(readLog/writeLog/addLog/clearLog相当)・schemaVersion
//    fallback・CSV組み立てのみを共有する。各アプリのstorage key・
//    record schema(教材固有フィールド)はアプリ側に残す
//    (Gaze Shared Foundationと同じく「契約は揃えるが実装は手書きを
//    維持する」領域が中心。ここで共有するのはlocalStorage I/Oの
//    メカニクスのみ)。
//  ・対象アプリはLEARNING_RECORD_FOUNDATION_APPSに明示登録した場合のみ
//    (全アプリ一括適用はしない。Phase T5-BはPilot 2本のみ: miru-hirogaru-app
//    ・hiragana-learn)。
// ============================================================
// Phase T5-E-B: Multi-Input sibling apps(miru-hirogaru-appと同型のFoundation未統合5本)を
// 追加。既存writer(readLog/writeLog/addLog等)をFoundationのdonomanaRecordReadLog/WriteLog/
// AddLog/ClearLogへ委譲する方式(directions-app方式)。Foundation API自体は追加していない。
// Phase T5-E-C: okane-app(okane_activity_log配列のみ委譲。okane_records集計統計objectは
// Learning Recordではないため対象外)・sst-app(sst_activity_log_v1配列のみ委譲。
// sst_diary_entries_v1〈きもち日記、音声入力を含みうる〉はPrivacy境界のため対象外)を追加。
// Phase T7-B Pilot A: mogura-tataki(既存Legacy Persistent、flat array `mogura_v3`)を追加。
// directions-app方式(既存writerをFoundationへ委譲、entry形状・60件ローリング上限は無変更)。
// Phase T7-B Pilot B: tokei-app(session-only→persistent新設。新規storage key `tokei_log`、
// 1クイズセット完了=1レコード。既存recordが存在しないためmigration概念自体が発生しない)。
// Phase T7-D: nazori-app(既存Legacy Persistent `nazori_records`をFoundationへ委譲)・
// bosai-app(session-only→persistent新設、新規storage key `bosai_log`)を追加。
// Phase T7-F Priority A: matching-app(新規storage key `matching_log`、1ゲーム完了=1レコード。
// ソロ/たいせん両モード対応、たいせんは個人名を含めずplayerCountのみ記録)・
// shiritori2(新規storage key `shiritori2_log`、1セッション完了=1レコード。完走/「ん」で
// 終わり早期終了の両方を正当な完了経路として記録)を追加。いずれも既存recordが存在しない
// ためmigration概念自体が発生しない。T7-F/T7-G完了、Production反映済み。
// Phase T7-I Priority B: janken-app(新規storage key `janken_log`、クイズモード1セット完了=
// 1レコード。たいせんモードは終了地点の無い連続プレイのためRecord対象外と判断)・
// register-app(新規storage key `register_log`、お会計1回完了=1レコード。当初は商品名を
// 保存せず商品点数・合計金額・おあずかり・おつりのみ記録していた)を追加。cup_gameは
// Inventoryの結果、終了地点の無い連続プレイでRecord Unitを自然に定義できないため今回は
// 見送り(Local RCのみ、Production未反映)。
// Phase T7-I' (User Review反映): 教師が授業後に振り返れるよう、janken-appはpayloadへ
// `mistakes`(間違えた問題のみ、question/selected/correct)を追加(全問正解時は空配列。
// 問題文・選択肢はアプリ固定データでPrivacy Low維持)。register-appはpayloadへ`items`
// (会計確定時点のcartスナップショット、name/quantity/unitPrice/subtotal)を追加。商品名は
// 教師の自由入力のため、今回からPrivacy classificationをLow→Medium相当として扱い、Help文言
// も更新した。商品マスターは後から変更されうるため、CSV出力時に現在の商品マスターから名前を
// 再取得せず、確定時点のsnapshotのみを参照する。両者ともschemaVersion:1のまま(v1 payload最終
// 確定、不要なversion bumpはしない)。
// Phase FISHING-APP-TIMING-SPEED-AND-LEARNING-RECORD-1: 'sakana-tsuri' added. It
// already used the canonical donomanaRecordCreate() Core Schema (see saveTrialRecord()
// in sakana-tsuri.html itself) and already carried a hand-copied-but-verified-
// byte-identical Learning Record Foundation JS block — this Set addition is what turns
// that manual copy into a properly generate.js-sourced, auto-regenerated one (指示:
// 「共通Foundationの生成ブロックを手編集しない。generate.jsが正本の箇所は正本を変更し、
// 再生成して生成物と一致させる」).
const LEARNING_RECORD_FOUNDATION_APPS = new Set(['miru-hirogaru-app', 'hiragana-learn', 'directions-app', 'kyou-no-kiroku', 'katakana-app', 'suji-manabou', 'mitsukete-touch-app', 'junban-miyou-app', 'kurabeyou-app', 'katachi-awase-app', 'dotchiga-ii-app', 'okane-app', 'sst-app', 'mogura-tataki', 'tokei-app', 'nazori-app', 'bosai-app', 'matching-app', 'shiritori2', 'janken-app', 'register-app', 'sawatte-hirogaru-app', 'sakana-tsuri',
  // Phase RINGO-POTTON-LEARNING-RECORD-1: りんごポットン(新規storage key `ringo_potton_log`、Core Schema、
  // 1活動(配達完了)=1レコード。既存recordが存在しないためmigration概念自体が発生しない)。
  'ringo-potton-app',
  // Phase CASHLESS-1: キャッシュレス(新規storage key `cashless_log`、Core Schema、1支払い完了=1レコード)。
  'cashless-app',
  // Phase LEARNING-RECORD-PROCESS-PHASE-C: じこくひょう(timetable_log)・すごろく(sugoroku_log)・カップゲーム(cup_game_log)。
  // いずれも記録を新設(Core Schema、1セッション/1ゲーム=1レコード、過程つき)。既存recordが存在しないためmigrationは発生しない。
  'timetable-app', 'sugoroku-app', 'cup_game']);

// ============================================================
//  Phase RECORD-NAV-1: 「学習のきろく」への共通chrome導線
//  ・対象はLEARNING_RECORD_FOUNDATION_APPS(21本、上記と同一Set、新規flag追加なし)
//  ・既存共通chrome(Home/全画面/ロック/A11y)と同じ「固定位置ボタン+マーカー冪等注入」
//    パターンを踏襲。空いているbottom-left(Home=top-left, Lock/FS=top-right,
//    A11y=bottom-right)へ配置し、既存chromeと重ならない。
//  ・docs/design-system/donomana-switch-scan-spec-v1_0.md §5.2は「共通chromeを
//    Switch Scan走査候補に含めることを推奨(R)」としており、既存Home/A11yボタンも
//    class="scannable" data-scan="1"を持つ。本ボタンも同じ規約に従うことで、
//    「新しい特別scanルールを作る」のではなく既存の確立された挙動へ合流させる。
//  ・視覚的には教材本体の主活動ボタンより弱いtone(小さめpill、アイコン+短いラベル)
//    とし、子どもの主操作(成功/失敗のCTA等)と混同されないようにする(先生・支援者向け)。
// ============================================================
const RECORD_NAV_HTML = [
  '<!-- record-nav-btn: 自動挿入 (generate.js) -->',
  '<style>#donomanaRecordNavBtn:focus-visible{outline:3px solid #00A99D;outline-offset:2px;}</style>',
  // 相対パス(/learning-records.html)を使う理由はhome-btnと同じ(SST-COMMON-RECORD-
  // DETAIL-FIX-1)。このボタンがまさに「学習の記録」への導線であるため、絶対URLの
  // せいで本番へ離脱すると、ローカル/ブランチで書いた記録が一切見えない(別オリジン
  // のためlocalStorageも空)という、記録機能そのものが壊れて見える不具合になる。
  `<a href="/learning-records.html" id="donomanaRecordNavBtn" data-donomana-chrome="record" data-supporter-only="true" aria-label="学習のきろくを見る（先生・支援者向け）" title="学習のきろくを見る（先生・支援者向け）" style="position:fixed;bottom:16px;left:16px;z-index:99997;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:8px 16px;border-radius:999px;background:rgba(255,255,255,0.92);color:#00857B;font-family:'M PLUS Rounded 1c','Rounded Mplus 1c',sans-serif;font-size:13px;font-weight:800;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,0.2);transition:transform .15s;" onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform='scale(1)'">📊 学習のきろく</a>`,
  '<!-- /record-nav-btn -->'
].join('\n');

// HTML文字列に対して「学習のきろく」導線を冪等に注入/除去する(favicon/home-btnと同じマーカー方式)。
// isTarget=falseの場合、既存の注入済みブロックがあれば除去する(対象からの除外にも対応)。
function injectRecordNavButton(html, isTarget) {
  if (typeof html !== 'string') return { html, action: 'skipped' };
  const startMark = '<!-- record-nav-btn: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /record-nav-btn -->';
  const startIdx = html.indexOf(startMark);
  if (!isTarget) {
    if (startIdx === -1) return { html, action: 'not-applicable' };
    const endIdx = html.indexOf(endMark, startIdx);
    if (endIdx === -1) return { html, action: 'skipped' };
    const newHtml = html.slice(0, startIdx) + html.slice(endIdx + endMark.length);
    return { html: newHtml, action: 'removed' };
  }
  if (startIdx !== -1) {
    const endIdx = html.indexOf(endMark, startIdx);
    if (endIdx !== -1) {
      const newHtml = html.slice(0, startIdx) + RECORD_NAV_HTML + html.slice(endIdx + endMark.length);
      return { html: newHtml, action: 'replaced' };
    }
  }
  const bodyMatch = html.match(/<body[^>]*>/);
  if (!bodyMatch) return { html, action: 'no-body' };
  const insertAt = bodyMatch.index + bodyMatch[0].length;
  const newHtml = html.slice(0, insertAt) + '\n' + RECORD_NAV_HTML + html.slice(insertAt);
  return { html: newHtml, action: 'inserted' };
}

function injectRecordNavButtonToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      const isTarget = LEARNING_RECORD_FOUNDATION_APPS.has(app.filename);
      const result = injectRecordNavButton(original, isTarget);
      if (result.action === 'skipped' || result.action === 'no-body' || result.action === 'not-applicable') {
        skipped++;
        log.push(`  ⏭️  ${fname} (${result.action})`);
        continue;
      }
      if (result.html !== original) {
        fs.writeFileSync(filePath, result.html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname} (${result.action})`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n📊 個別アプリHTML への「学習のきろく」導線挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}

function buildLearningRecordFoundationJSHTML() {
  return [
    '<!-- learning-record-foundation-js: 自動挿入 (generate.js) -->',
    '<script>',
    '/* Donomana Learning Record Foundation (Phase T5-B PoC) — shared localStorage-backed',
    '   activity-log read/write/normalize helpers common to Learning Record Standard v1.0',
    '   (docs/design-system/donomana-learning-record-standard-v1_0.md). Auto-injected by',
    '   generate.js — edit generate.js\'s buildLearningRecordFoundationJSHTML() instead of',
    '   this block directly. Each app keeps its own storage key and its own record shape;',
    '   this Foundation standardizes only the read/write/normalize/CSV mechanics, never',
    '   the app-specific payload fields. */',
    '// Phase T7-H1: this function\'s own documented contract (Standard §9 —',
    '// "存在しない/壊れている場合は[]") already promised an array-or-[] return, but the',
    '// implementation only guarded a missing key and a JSON.parse failure — a storage',
    '// value that is valid JSON but NOT an array (e.g. {}, "hello", 123, true, null, an',
    '// object) parsed successfully and was returned as-is, silently breaking that',
    '// contract. donomanaRecordAddLog() (below) trusts this return value and calls',
    '// .push() on it directly with no guard of its own, so that gap surfaced there as',
    '// "log.push is not a function" (or a TypeError reading a property of null) instead',
    '// of here. Fixing the single point where raw storage is parsed — rather than adding',
    '// a second Array.isArray check in every caller — makes every caller (Add and any',
    '// direct Read caller across the 15 Foundation apps) safe at once, matching the',
    '// per-app defensive `Array.isArray(log) ? log : []` wrapper a few apps (e.g.',
    '// katachi-awase-app\'s own readLog()) already had to add locally for the same reason.',
    'function donomanaRecordReadLog(storageKey) {',
    '  try {',
    '    var raw = localStorage.getItem(storageKey);',
    '    if (!raw) return [];',
    '    var parsed = JSON.parse(raw);',
    '    return Array.isArray(parsed) ? parsed : [];',
    '  } catch (e) { return []; }',
    '}',
    '// Phase LEARNING-RECORD-STORAGE-SAVE-SAFETY-1: setItem失敗(QuotaExceededError等)を',
    '// silentに握りつぶさない。呼び出し元はdonomanaRecordWriteLog()の戻り値、または',
    '// donomanaRecordLastSaveResult()で直近の書き込み結果を判定できる。失敗時は',
    '// donomanaRecordNotifySaveFailure()が自動的に利用者へ通知する(視覚+スクリーンリーダー)。',
    '// 既存key/schema/呼び出し方は一切変更しない(戻り値を見ない既存呼び出し元は今まで通り',
    '// 動作する。Root Cause: docs/records/learning-record-storage-capacity-audit-v1_0.md §4)。',
    'var __donomanaLastSaveResult = { ok: true, reason: null };',
    'function donomanaRecordLastSaveResult() { return __donomanaLastSaveResult; }',
    'function donomanaRecordClassifySaveError(e) {',
    '  var name = e && e.name;',
    '  var code = (e && typeof e.code === \'number\') ? e.code : null;',
    '  if (name === \'QuotaExceededError\' || name === \'NS_ERROR_DOM_QUOTA_REACHED\' || code === 22 || code === 1014) return \'quota\';',
    '  if (name === \'SecurityError\') return \'security\';',
    '  return \'unknown\';',
    '}',
    'function donomanaRecordNotifySaveFailure() {',
    '  var msg = \'学習の記録を保存できませんでした。端末の保存容量やブラウザの設定をご確認ください。\';',
    '  try {',
    '    var el = document.getElementById(\'donomanaRecordSaveFailureBanner\');',
    '    if (!el) {',
    '      el = document.createElement(\'div\');',
    '      el.id = \'donomanaRecordSaveFailureBanner\';',
    '      el.setAttribute(\'role\', \'alert\');',
    '      el.setAttribute(\'aria-live\', \'assertive\');',
    '      el.style.cssText = \'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);max-width:92vw;background:#8a1c1c;color:#fff;font-size:14px;font-weight:700;line-height:1.5;padding:10px 18px;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.35);z-index:100000;text-align:center;\';',
    '      document.body.appendChild(el);',
    '    }',
    '    el.textContent = msg;',
    '    el.style.display = \'block\';',
    '    clearTimeout(donomanaRecordNotifySaveFailure._t);',
    '    donomanaRecordNotifySaveFailure._t = setTimeout(function () { el.style.display = \'none\'; }, 6000);',
    '  } catch (e) {}',
    '  if (typeof window.donomanaAnnounce === \'function\') {',
    '    try { window.donomanaAnnounce(msg, { priority: \'assertive\' }); } catch (e2) {}',
    '  }',
    '}',
    'function donomanaRecordWriteLog(storageKey, log) {',
    '  try {',
    '    localStorage.setItem(storageKey, JSON.stringify(log));',
    '    __donomanaLastSaveResult = { ok: true, reason: null };',
    '  } catch (e) {',
    '    __donomanaLastSaveResult = { ok: false, reason: donomanaRecordClassifySaveError(e) };',
    '    donomanaRecordNotifySaveFailure();',
    '  }',
    '  return __donomanaLastSaveResult;',
    '}',
    'function donomanaRecordAddLog(storageKey, entry) {',
    '  var log = donomanaRecordReadLog(storageKey);',
    '  log.push(entry);',
    '  donomanaRecordWriteLog(storageKey, log);',
    '  return log;',
    '}',
    'function donomanaRecordClearLog(storageKey) {',
    '  donomanaRecordWriteLog(storageKey, []);',
    '}',
    '// schemaVersion欠落 = legacy v1として扱う(Standard §9)。既存フィールドは書き換えない。',
    'function donomanaRecordNormalizeLegacy(entry) {',
    '  if (entry && typeof entry === \'object\' && entry.schemaVersion == null) entry.schemaVersion = 1;',
    '  return entry;',
    '}',
    '// Standard Core Schemaに沿った新規recordを組み立てる(将来のnested payload移行用。',
    '// 既存2 Pilotの実データ形式は変更しない。関数として提供し単体テストのみ対象)。',
    'function donomanaRecordCreate(appId, activity, inputMethod, payload) {',
    '  return {',
    '    timestamp: new Date().toISOString(),',
    '    appId: appId,',
    '    activity: activity,',
    '    inputMethod: (typeof inputMethod === \'string\') ? inputMethod : null,',
    '    schemaVersion: 1,',
    '    payload: payload || {}',
    '  };',
    '}',
    '// UTF-8 BOM付きCSV文字列を組み立てる(Standard §17)。rows: 2次元配列(先頭行=header)。',
    '// ダウンロードUI自体は各アプリの既存実装を維持し、統一しない。',
    'function donomanaRecordBuildCsv(rows) {',
    '  function esc(v) {',
    '    var s = (v === null || v === undefined) ? \'\' : String(v);',
    '    return /["\\,\\n]/.test(s) ? \'"\' + s.replace(/"/g, \'""\') + \'"\' : s;',
    '  }',
    '  var body = rows.map(function(r) { return r.map(esc).join(\',\'); }).join(\'\\n\');',
    '  return \'\\uFEFF\' + body;',
    '}',
    '// Phase T5-C: Composite Storage Adapter — storageKeyの値がrecord配列そのものではなく',
    '// { records: [...], ...他のapp-specific property } のような複合objectの場合に、',
    '// 指定fieldだけを読み書きし、他のpropertyを完全に保持する(既知/未知を問わず)。',
    '// kyou-no-kiroku専用ではなく、同様の複合storage構造を持つ将来アプリでも再利用できる',
    '// 汎用primitiveとして提供する。array-basedのdonomanaRecordReadLog/WriteLogを',
    '// 複合objectのstorageKeyへ直接使わないこと(recordsだけの配列で他propertyを',
    '// 上書き破壊してしまう)。',
    'function donomanaRecordReadNestedCollection(storageKey, field) {',
    '  try {',
    '    var raw = localStorage.getItem(storageKey);',
    '    var obj = raw ? JSON.parse(raw) : null;',
    '    var arr = (obj && typeof obj === \'object\' && !Array.isArray(obj)) ? obj[field] : undefined;',
    '    return Array.isArray(arr) ? arr : [];',
    '  } catch (e) { return []; }',
    '}',
    '// Phase LEARNING-RECORD-STORAGE-SAVE-SAFETY-1: setItem失敗をsilentに握りつぶさない。',
    '// 戻り値はdonomanaRecordLastSaveResult()と同じ{ok,reason}形式(呼び出し元が既存のまま',
    '// 戻り値を使わなくても壊れない)。失敗時はdonomanaRecordNotifySaveFailure()が自動通知する。',
    'function donomanaRecordWriteNestedCollection(storageKey, field, collection) {',
    '  try {',
    '    var raw = localStorage.getItem(storageKey);',
    '    var obj = null;',
    '    try { obj = raw ? JSON.parse(raw) : null; } catch (e2) { obj = null; }',
    '    if (!obj || typeof obj !== \'object\' || Array.isArray(obj)) obj = {};',
    '    obj[field] = collection;',
    '    localStorage.setItem(storageKey, JSON.stringify(obj));',
    '    __donomanaLastSaveResult = { ok: true, reason: null };',
    '  } catch (e) {',
    '    __donomanaLastSaveResult = { ok: false, reason: donomanaRecordClassifySaveError(e) };',
    '    donomanaRecordNotifySaveFailure();',
    '  }',
    '  return __donomanaLastSaveResult;',
    '}',
    '// Phase T5-D: UI Foundation — Data Foundation(read/write/normalize/CSV)とは責務を分離した',
    '// 純粋な表示整形/grouping関数群(DOM操作なし、副作用なし)。Common Viewerの「Core表示」を',
    '// 構成する最小限のhelperのみを提供し、教材固有の要約文(例:「『あ』のなぞり」)は各アプリの',
    '// adapter責務のまま残す(Switch Scan共通仕様16.3節と同じ、helperはlifecycle/整形、',
    '// adapterはcontentという責務分離)。',
    '// timeValueはISO 8601・ja-JPロケール文字列('
      + '"2026/8/29 19:28:18"'
      + ')・epoch msのいずれでも受け付け、解析できない場合は元の値をそのまま返す(値の欠落・空文字表示を防ぐ)。',
    'function donomanaRecordFormatDateTime(timeValue) {',
    '  try {',
    '    if (timeValue === null || timeValue === undefined || timeValue === \'\') return \'\';',
    '    var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);',
    '    if (isNaN(d.getTime())) return (timeValue === null || timeValue === undefined) ? \'\' : String(timeValue);',
    '    var p = function (n) { return n < 10 ? \'0\' + n : String(n); };',
    '    return (d.getMonth() + 1) + \'/\' + d.getDate() + \' \' + p(d.getHours()) + \':\' + p(d.getMinutes());',
    '  } catch (e) { return (timeValue === null || timeValue === undefined) ? \'\' : String(timeValue); }',
    '}',
    '// Phase T5-E-A\': CSV Date/Time Excel Compatibility Fix — Excelは日時1列のCSV文字列を日付/時刻値',
    '// として自動認識するが、CSVには列幅情報を保存できないため既定列幅に収まらず「#######」表示に',
    '// なる(内部timestampやData Foundationのnormalize処理は無変更、CSV表示専用のpure helper)。',
    '// 日付・時刻の2列へ分離するだけでは不十分だった点に注意(実Excelで検証して判明): ハイフン',
    '// 区切り("2026-08-30")・スラッシュ区切り・漢字区切り("2026年8月30日")はいずれもExcelの自動',
    '// 日付認識に該当し、月または日が2桁の日付(1年の大半)では既定列幅を超えて結局#######に',
    '// なる。ドット区切り("2026.08.30")のみExcelの自動認識に該当せず常にプレーンテキストとして',
    '// 表示されることを実Excel COM検証で確認したため採用する。時刻(HH:MM:SS、コロン区切り)は',
    '// 自動的に時刻値へ変換されるが表示文字列が最大8文字("23:59:59")に収まり既定列幅を超えない',
    '// ことを確認済みのため、読みやすさを優先しコロン区切りのまま維持する。',
    '// timeValueはdonomanaRecordFormatDateTimeと同じくISO 8601・ja-JPロケール文字列・epoch ms・',
    '// Dateいずれも受け付ける。ローカル時刻basisで整形する(既存Viewerの表示・',
    '// donomanaRecordFormatDateTimeと同じlocal basisに揃え、UTCとの新たな時差混乱を作らない)。',
    '// 解析できない場合は元の文字列をdateへそのまま保持し(空白化・推測変換はしない)、timeは',
    '// 空文字を返す。',
    'function donomanaRecordFormatCsvDateTime(timeValue) {',
    '  try {',
    '    if (timeValue === null || timeValue === undefined || timeValue === \'\') return { date: \'\', time: \'\' };',
    '    var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);',
    '    if (isNaN(d.getTime())) return { date: String(timeValue), time: \'\' };',
    '    var p = function (n) { return n < 10 ? \'0\' + n : String(n); };',
    '    var date = d.getFullYear() + \'.\' + p(d.getMonth() + 1) + \'.\' + p(d.getDate());',
    '    var time = p(d.getHours()) + \':\' + p(d.getMinutes()) + \':\' + p(d.getSeconds());',
    '    return { date: date, time: time };',
    '  } catch (e) { return { date: (timeValue === null || timeValue === undefined) ? \'\' : String(timeValue), time: \'\' }; }',
    '}',
    '// entriesを日付ごとにグループ化する(新しい日付が先頭、group内も新しい順)。getTimeFnを渡さない',
    '// 場合はentry.timeを使う。解析できないtimestampのentryは「日付不明」groupへ末尾でまとめる',
    '// (無視・削除はしない)。',
    'function donomanaRecordGroupByDate(entries, getTimeFn) {',
    '  function dateKey(d) {',
    '    var p = function (n) { return n < 10 ? \'0\' + n : String(n); };',
    '    return d.getFullYear() + \'-\' + p(d.getMonth() + 1) + \'-\' + p(d.getDate());',
    '  }',
    '  var todayKey = dateKey(new Date());',
    '  var yesterdayKey = dateKey(new Date(Date.now() - 86400000));',
    '  var groups = {};',
    '  (entries || []).forEach(function (entry) {',
    '    var raw = getTimeFn ? getTimeFn(entry) : entry.time;',
    '    var d = new Date(raw);',
    '    var valid = !isNaN(d.getTime());',
    '    var key = valid ? dateKey(d) : \'__unknown__\';',
    '    if (!groups[key]) groups[key] = [];',
    '    groups[key].push({ entry: entry, ms: valid ? d.getTime() : -1 });',
    '  });',
    '  var keys = Object.keys(groups).sort(function (a, b) {',
    '    if (a === \'__unknown__\') return 1;',
    '    if (b === \'__unknown__\') return -1;',
    '    return a < b ? 1 : (a > b ? -1 : 0);',
    '  });',
    '  return keys.map(function (key) {',
    '    var items = groups[key].slice().sort(function (a, b) { return b.ms - a.ms; });',
    '    var label = key === \'__unknown__\' ? \'日付不明\'',
    '      : key === todayKey ? \'きょう\'',
    '      : key === yesterdayKey ? \'きのう\'',
    '      : (function () { var p = key.split(\'-\'); return parseInt(p[1], 10) + \'/\' + parseInt(p[2], 10); })();',
    '    return { dateLabel: label, entries: items.map(function (x) { return x.entry; }) };',
    '  });',
    '}',
    '// inputMethodを利用者向け日本語ラベルへ変換する(Standard Core Schema §5のenumのみ対応)。',
    '// 未知の値・null/undefinedはnullを返す。呼び出し側はnullのとき「不明」等を表示せず、',
    '// 非表示にすることを推奨する(推測禁止の既存方針を維持)。',
    'function donomanaRecordFormatInputMethod(inputMethod) {',
    '  var MAP = { touch: \'タッチ\', gaze: \'視線\', switch: \'スイッチ\', keyboard: \'キーボード\', click: \'クリック\' };',
    '  if (inputMethod === null || inputMethod === undefined) return null;',
    '  return MAP[inputMethod] || null;',
    '}',
    '// hiragana-learn/katakana-appのtracingJudgmentLevel(easy/standard/precise)を',
    '// 利用者向け日本語ラベルへ変換する。フィールド欠落(legacy record)・未知の値はnullを返す。',
    'function donomanaRecordFormatTracingLevel(level) {',
    '  var MAP = { easy: \'やさしく\', standard: \'ひょうじゅん\', precise: \'ていねいに\' };',
    '  return MAP[level] || null;',
    '}',
    '// 記録の鍵(端末共通「きろくの あんしょうばんごう」。第1段階)。元: tools/record-lock/record-lock-core.js',
    RECORD_LOCK_CORE_SRC,
    '</script>',
    '<!-- /learning-record-foundation-js -->'
  ].join('\n');
}

// 記録の鍵の部品(元は tools/record-lock/record-lock-core.js)。Foundation注入ブロックと
// learning-records.html の両方へ同じ文字列を取り込む(preview-syncの許可リストに新規ファイルを増やさないため)。
const RECORD_LOCK_CORE_SRC = fs.readFileSync(require('path').join(__dirname, 'tools', 'record-lock', 'record-lock-core.js'), 'utf-8').replace(/\r\n/g, '\n').replace(/\s+$/, '');

function injectRecordLockCoreToLearningRecords() {
  const fname = 'learning-records.html';
  if (!fs.existsSync(fname)) { console.log('  ⏭️  ' + fname + ' (ファイルなし)'); return; }
  const startMark = '<!-- record-lock-core: 自動挿入 (generate.js) -->';
  const endMark = '<!-- /record-lock-core -->';
  const block = [startMark, '<script>', RECORD_LOCK_CORE_SRC, '</script>', endMark].join('\n');
  const original = fs.readFileSync(fname, 'utf-8');
  let html = original;
  const s0 = html.indexOf(startMark);
  if (s0 !== -1) {
    const e0 = html.indexOf(endMark, s0);
    if (e0 !== -1) html = html.slice(0, s0) + block + html.slice(e0 + endMark.length);
  } else {
    const anchor = '<script src="assets/js/record-dashboard-foundation.js"></script>';
    const at = html.indexOf(anchor);
    if (at === -1) { console.log('  ❌ ' + fname + ' (挿入位置が見つかりません)'); return; }
    html = html.slice(0, at) + block + '\n' + html.slice(at);
  }
  if (html !== original) { fs.writeFileSync(fname, html, 'utf-8'); console.log('  ✅ ' + fname + ' (記録の鍵の部品)'); }
  else console.log('  ⏭️  ' + fname + ' (記録の鍵の部品: 既に最新)');
}

function injectLearningRecordFoundationToAppHtmls(apps) {
  const jsStartMark = '<!-- learning-record-foundation-js: 自動挿入 (generate.js) -->';
  const jsEndMark   = '<!-- /learning-record-foundation-js -->';
  const jsBlock = buildLearningRecordFoundationJSHTML();
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    if (!LEARNING_RECORD_FOUNDATION_APPS.has(app.filename)) continue;
    const fname = `${app.filename}.html`;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      let html = original;

      // 既存マーカーがあれば差し替え、なければ挿入する。
      // -- Gaze Shared Foundationは「ファイル内最後の<script>タグ」をアンカーに
      //    採用しているが、これは「共通chrome scriptは全アプリでアプリ本体script
      //    より前に位置する」という前提に依存する。hiragana-learn.htmlで検証した
      //    ところ、この前提はM11/M12 Multi-Input教材以外では成立しない(RECORD
      //    scriptブロックの直後に独自のフルスクリーン共通scriptが続く構成のため、
      //    「最後の<script>」がRECORDブロックより後ろに来て donomanaRecordReadLog
      //    等が未定義のまま呼ばれるバグを本Phaseで発見・修正)。
      //    そのためLearning Record Foundationは、各Pilotアプリが実際に
      //    donomanaRecord*() を呼び出している最初の箇所を探し、その箇所を含む
      //    <script>タグの直前へ挿入する(=呼び出しより確実に前に来る)。
      const jsStartIdx = html.indexOf(jsStartMark);
      if (jsStartIdx !== -1) {
        const jsEndIdx = html.indexOf(jsEndMark, jsStartIdx);
        if (jsEndIdx !== -1) html = html.slice(0, jsStartIdx) + jsBlock + html.slice(jsEndIdx + jsEndMark.length);
      } else {
        const usageIdx = html.indexOf('donomanaRecord');
        const anchorScriptIdx = usageIdx !== -1 ? html.lastIndexOf('<script>', usageIdx) : -1;
        const insertAt = anchorScriptIdx !== -1 ? anchorScriptIdx : html.lastIndexOf('<script>');
        if (insertAt !== -1) {
          html = html.slice(0, insertAt) + jsBlock + '\n' + html.slice(insertAt);
        }
      }

      if (html !== original) {
        fs.writeFileSync(filePath, html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname}`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n📊 Learning Record Foundation挿入(PoC対象アプリのみ): ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0) log.forEach(l => console.log(l));
}

// ============================================================
//  ファビコン関連: 全ページの <head> に統一して挿入する
//  ・サイトルート絶対パス指定 (/) なので
//    どの階層のページからも同じファビコンが参照される
// ============================================================
const FAVICON_TAGS_BASE = [
  '<!-- favicon: 自動挿入 (generate.js) -->',
  `<link rel="icon" href="${BASE_PATH}/favicon.ico" sizes="48x48">`,
  `<link rel="icon" type="image/svg+xml" href="${BASE_PATH}/favicon.svg">`,
  `<link rel="icon" type="image/png" sizes="32x32" href="${BASE_PATH}/favicon-32.png">`,
  `<link rel="icon" type="image/png" sizes="16x16" href="${BASE_PATH}/favicon-16.png">`,
  `<link rel="apple-touch-icon" sizes="180x180" href="${BASE_PATH}/apple-touch-icon.png">`,
  `<link rel="manifest" href="${BASE_PATH}/site.webmanifest">`,
];
const FAVICON_THEME_COLOR_TAG = `<meta name="theme-color" content="#00A99D">`;
const FAVICON_TAGS = [...FAVICON_TAGS_BASE, FAVICON_THEME_COLOR_TAG, '<!-- /favicon -->'].join('\n  ');
// Phase AUDIT-35-FIX-2: kyou-no-kiroku/mogura-tataki/ongaku-appは、このブロックが
// 導入されるより前から独自のtheme-color(#4A4270/#0f0e17)をhead先頭付近に手書きしていた。
// injectFavicon()は自分自身のマーカーに対してのみ冪等で、マーカー外の既存theme-colorの
// 有無は見ていなかったため、実行するたびに2つ目のtheme-color(#00A99D)が残り続けていた
// (3アプリで確認、他32アプリは重複なし)。テーマ色の値そのものは変えず、二重注入だけを
// 解消するため、このtheme-color行のみを条件付きにする。
const FAVICON_TAGS_NO_THEME_COLOR = [...FAVICON_TAGS_BASE, '<!-- /favicon -->'].join('\n  ');

// HTML文字列に対してファビコンタグを冪等に注入する
// ・既に挿入済みなら何もしない (同じマーカーで再挿入を防止)
// ・既存の "<!-- favicon: 自動挿入" ブロックがあれば置き換え
// ・なければ </head> 直前に挿入
// ・自分自身のマーカーブロックの外に既にtheme-colorが手書きされている場合、
//   このブロック側のtheme-colorは注入しない(二重防止、AUDIT-35-FIX-2)
// 戻り値: { html, action: 'inserted'|'replaced'|'skipped'|'no-head' }
function injectFavicon(html) {
  if (typeof html !== 'string') return { html, action: 'skipped' };
  const startMark = '<!-- favicon: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /favicon -->';
  const startIdx = html.indexOf(startMark);
  const endIdxForStrip = startIdx !== -1 ? html.indexOf(endMark, startIdx) : -1;
  const withoutOwnBlock = endIdxForStrip !== -1
    ? html.slice(0, startIdx) + html.slice(endIdxForStrip + endMark.length)
    : html;
  const hasExternalThemeColor = /<meta\s+name=["']theme-color["']/i.test(withoutOwnBlock);
  const tags = hasExternalThemeColor ? FAVICON_TAGS_NO_THEME_COLOR : FAVICON_TAGS;
  if (startIdx !== -1) {
    // 既存ブロックを置き換え
    const endIdx = html.indexOf(endMark, startIdx);
    if (endIdx !== -1) {
      const tail = endIdx + endMark.length;
      const newHtml = html.slice(0, startIdx) + tags + html.slice(tail);
      return { html: newHtml, action: 'replaced' };
    }
  }
  // </head> の直前に挿入
  const headEnd = html.indexOf('</head>');
  if (headEnd === -1) return { html, action: 'no-head' };
  // インデント調整: </head> 行のインデントを取得
  const lineStart = html.lastIndexOf('\n', headEnd) + 1;
  const indent = html.slice(lineStart, headEnd).match(/^\s*/)[0];
  const insertion = indent + tags + '\n' + indent;
  const newHtml = html.slice(0, headEnd) + insertion + html.slice(headEnd);
  return { html: newHtml, action: 'inserted' };
}

// ============================================================
//  PWA(Phase T9-B): manifest/theme-color注入(静的ページ向け)
//  ・about.html等は既に独自のfavicon <link>を手書きしているため、
//    FAVICON_TAGS一式を重複挿入せず、manifest linkとtheme-colorだけを
//    別マーカーで冪等注入する(docs/design-system/
//    donomana-pwa-architecture-v1_0.md §2.3で確認したgapの解消)。
// ============================================================
const PWA_MANIFEST_TAGS = [
  '<!-- pwa-manifest: 自動挿入 (generate.js) -->',
  `<link rel="manifest" href="${BASE_PATH}/site.webmanifest">`,
  `<meta name="theme-color" content="#00A99D">`,
  '<!-- /pwa-manifest -->'
].join('\n  ');

// generate.jsの管理対象外(hand-authored)だが、manifest linkは持たせたい
// 静的ページ。apps-data.json未登録のため、injectFaviconToAppHtmls()の
// 対象(apps配列由来)には含まれない。
const PWA_MANIFEST_TARGET_FILES = [
  'about.html', 'philosophy.html', 'terms.html', 'wizard.html',
  'home-screen-guide.html', '404.html', 'learning-records.html', 'related-sites.html',
  'offline-guide.html'
];

// Service Worker登録scriptタグ。全35アプリへの個別貼付は禁止(§21)のため、
// Top + Pilot 3ページにのみ注入する。
const PWA_REGISTER_TAGS = [
  '<!-- pwa-register: 自動挿入 (generate.js) -->',
  `<script src="${BASE_PATH}/assets/js/pwa-register.js" defer></script>`,
  '<!-- /pwa-register -->'
].join('\n  ');

const PWA_REGISTER_TARGET_FILES = [
  'index.html', 'learning-records.html', 'janken-app.html', 'tokei-app.html'
];

// マーカーコメントで囲んだblockを冪等注入する汎用helper(injectFavicon()と
// 同じ方式)。startMark/endMarkが既にあれば置換、なければ</head>直前へ挿入。
function injectMarkedBlock(html, tags, startMark, endMark) {
  if (typeof html !== 'string') return { html, action: 'skipped' };
  const startIdx = html.indexOf(startMark);
  if (startIdx !== -1) {
    const endIdx = html.indexOf(endMark, startIdx);
    if (endIdx !== -1) {
      const tail = endIdx + endMark.length;
      const newHtml = html.slice(0, startIdx) + tags + html.slice(tail);
      return { html: newHtml, action: 'replaced' };
    }
  }
  const headEnd = html.indexOf('</head>');
  if (headEnd === -1) return { html, action: 'no-head' };
  const lineStart = html.lastIndexOf('\n', headEnd) + 1;
  const indent = html.slice(lineStart, headEnd).match(/^\s*/)[0];
  const insertion = indent + tags + '\n' + indent;
  const newHtml = html.slice(0, headEnd) + insertion + html.slice(headEnd);
  return { html: newHtml, action: 'inserted' };
}

// fileList(ルート直下のファイル名配列)へ、指定したマーカーblockを一括・
// 冪等に注入する。apps-data.json由来ではなく、明示的なファイル名リストを
// 直接扱う(静的ページ・Pilot登録のように対象が固定少数のケース向け)。
function injectMarkedBlockToFiles(fileList, tags, startMark, endMark, label) {
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const fname of fileList) {
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) {
      notFound++;
      log.push(`  ⏭️  ${fname} (ファイルなし)`);
      continue;
    }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      const result = injectMarkedBlock(original, tags, startMark, endMark);
      if (result.action === 'skipped' || result.action === 'no-head') {
        skipped++;
        log.push(`  ⚠️  ${fname} (${result.action})`);
        continue;
      }
      if (result.html !== original) {
        fs.writeFileSync(filePath, result.html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname} (${result.action})`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n📱 ${label}: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0) log.forEach(l => console.log(l));
}

// filename → themeClass のマッピング（app-intro.html のCSSに対応）
const THEME_CLASS_MAP = {
  'hiragana-learn':   'theme-hiragana',
  'katakana-app':     'theme-katakana',
  'nazori-app':       'theme-nazori',
  'janken-app':       'theme-janken',
  'shiritori2':       'theme-shiritori',
  'okane-app':        'theme-okane',
  'register-app':     'theme-register',
  'tokei-app':        'theme-tokei',
  'schedule-app':     'theme-schedule',
  'timetable-app':    'theme-jikokuhyo',
  'bosai-app':        'theme-bousai',
  'matching-app':     'theme-matching',
  'sugoroku-app':     'theme-sugoroku',
  // 'tyushi' はマッピングせず動的生成(iconColorのオレンジ系。theme-sst=シアン系との重複を回避)
  'cup_game':         'theme-cupgame',
  'sst-app':          'theme-sst',
  'kimochi-board':    'theme-board',
  'drawing-app':      'theme-oekaki',
  'yomikaki-app':     'theme-yomikaki',
  // 'slideshow-sakusei' はマッピングせず動的生成(theme-oekaki=緑系との重複を回避)
  'directions-app':   'theme-directions',
};

function generateIntroCard(app) {
  const mappedTheme = THEME_CLASS_MAP[app.filename];
  const themeClass  = app.themeClass || mappedTheme || safeClassName('theme-', app.filename);
  app._themeClass = themeClass;
  app._dynamicTheme = !mappedTheme && !app.themeClass;
  const catKey = CAT_MAP[app.category] || app.category;
  const featuresHTML = app.features.map(f =>
    `          <li>${f.icon} ${f.title}：${f.desc}</li>`
  ).join('\n');
  const a11yHTML = app.a11y.map(a =>
    `          <span class="access-badge">${a}</span>`
  ).join('');
  return `
    <!-- ${app.title} -->
    <div class="intro-card ${themeClass}" data-cat="${catKey}">
      <div class="intro-card-header">
        ${fs.existsSync(`./assets/icons/${app.id}.png`)
          ? `<img class="intro-icon-img" src="assets/icons/${app.id}.png" alt="" width="64" height="64" loading="lazy" style="width:64px;height:64px;flex-shrink:0;filter:drop-shadow(0 4px 12px rgba(0,0,0,0.12));">`
          : `<div class="intro-icon" style="font-size:40px;background:${app.iconColor};width:64px;height:64px;border-radius:16px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${app.icon}</div>`}
        <div class="intro-header-text">
          <div class="intro-app-name">${app.title}</div>
          <span class="intro-tag">${app.tags_display}</span><br>
          <a class="intro-launch-btn" href="${appLaunchLink(app, '').href}"${appLaunchLink(app, '').attrs}>▶ アプリをひらく</a>
        </div>
        <div class="intro-header-side">
          <div class="header-qr-block"><div class="header-qr-label">QR</div><div class="header-qr-img" data-url="${app.externalUrl || `${BASE_URL}/${app.filename}.html`}"></div></div>
          <a href="${BASE_URL}/#contactSection" class="header-report-btn" target="_blank"><span class="header-report-icon">✏️</span><span class="header-report-text"><span class="header-report-title">実践報告を送る</span></span></a>
        </div>
      </div>
      <div class="intro-body">
        <div><div class="intro-section-title">概要・ねらい</div><p class="intro-text">${app.summary}</p></div>
        <div><div class="intro-section-title">主な機能</div><ul class="feature-list">
${featuresHTML}
        </ul></div>
        <div><div class="intro-section-title">使い方</div><p class="intro-text">${app.steps.map((s,i) => `${i+1}. ${s.label}：${s.desc}`).join(' ')}</p></div>
        <div><div class="intro-section-title">アクセシビリティ</div><div class="access-badges">
          ${a11yHTML}
        </div></div>
        <div><div class="intro-section-title">授業での活用</div><div class="practice-box">
          <div class="practice-item"><span class="practice-label">対象</span><span class="practice-text">${app.lesson.target}</span></div>
          <div class="practice-item"><span class="practice-label">ねらい</span><span class="practice-text">${app.lesson.goal}</span></div>
          <div class="practice-item"><span class="practice-label">使い方</span><span class="practice-text">${app.lesson.howto}</span></div>
          <div class="practice-item"><span class="practice-label">工夫</span><span class="practice-text">${app.lesson.tips}</span></div>
        </div></div>
        <div><div class="intro-section-title">使用上の留意点</div><div class="caution-box"><p>${app.caution}</p></div></div>
      </div>
    </div>`;
}

// ============================================================
//  ItemList(LearningResource)構造化データの共通生成
//  ・index.html / app-intro.html など複数ページで再利用
// ============================================================
function buildMaterialsItemListJsonLd(apps, listName) {
  const itemListElement = apps.map((app, i) => ({
    "@type": "ListItem",
    "position": i + 1,
    "item": {
      "@type": ["CreativeWork", "LearningResource"],
      "name": app.title,
      "url": `${BASE_URL}/app-details/${app.filename}-detail.html`,
      "description": (app.summary || '').replace(/\s+/g, '').slice(0, 100),
      "learningResourceType": "教育用ICTアプリ",
      "isAccessibleForFree": true,
      "inLanguage": "ja",
      "audience": { "@type": "EducationalAudience", "educationalRole": "teacher" }
    }
  }));
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": listName,
    "numberOfItems": apps.length,
    "itemListElement": itemListElement
  };
}

function injectStructuredDataBlock(html, jsonLd, markerKey) {
  const startMarker = `<!-- STRUCTURED_DATA_${markerKey}_START -->`;
  const endMarker    = `<!-- STRUCTURED_DATA_${markerKey}_END -->`;
  const block = `${startMarker}\n<script type="application/ld+json">\n${JSON.stringify(jsonLd, null, 2)}\n</script>\n${endMarker}`;
  const existStart = html.indexOf(startMarker);
  if (existStart !== -1) {
    const existEnd = html.indexOf(endMarker) + endMarker.length;
    return html.slice(0, existStart) + block + html.slice(existEnd);
  }
  const headEnd = html.indexOf('</head>');
  if (headEnd !== -1) return html.slice(0, headEnd) + block + '\n' + html.slice(headEnd);
  return html;
}

// ============================================================
//  app-intro.html: canonical / OGP / Twitter Card / 構造化データを
//  丸ごと整備する(元ファイルにOGPが一切無かったため新規追加)
//  ・冪等: マーカーで既存ブロックを検出して置き換える
// ============================================================
function ensureAppIntroSEOTags(html) {
  const pageUrl   = `${BASE_URL}/app-intro.html`;
  const pageTitle = '特別支援教育の無料アプリ一覧｜学習・自立活動｜どのまな';
  const pageDesc  = '特別支援教育で使える無料のブラウザ教材を一覧で紹介。ひらがな・時計・SST・すごろくなどを目的別に探せます。iPad対応やスイッチスキャン対応でも絞り込み可能。インストール不要。';
  const siteName  = 'どのまな';

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${pageTitle}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${pageDesc}">`);

  const startMarker = '<!-- SEO_TAGS_APPINTRO_START -->';
  const endMarker    = '<!-- SEO_TAGS_APPINTRO_END -->';
  const block = `${startMarker}
<link rel="canonical" href="${pageUrl}">
<meta property="og:title" content="${pageTitle}">
<meta property="og:description" content="${pageDesc}">
<meta property="og:type" content="website">
<meta property="og:url" content="${pageUrl}">
<meta property="og:locale" content="ja_JP">
<meta property="og:site_name" content="${siteName}">
<meta property="og:image" content="${HOME_OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${pageTitle}">
<meta name="twitter:description" content="${pageDesc}">
<meta name="twitter:image" content="${HOME_OG_IMAGE}">
${endMarker}`;

  const existStart = html.indexOf(startMarker);
  if (existStart !== -1) {
    const existEnd = html.indexOf(endMarker) + endMarker.length;
    html = html.slice(0, existStart) + block + html.slice(existEnd);
  } else {
    // meta description の直後に挿入(無ければ </head> の直前)
    const descRe = /(<meta[^>]*name="description"[^>]*\/?>)/;
    if (descRe.test(html)) {
      html = html.replace(descRe, `$1\n${block}`);
    } else {
      const headEnd = html.indexOf('</head>');
      html = html.slice(0, headEnd) + block + '\n' + html.slice(headEnd);
    }
  }

  return html;
}

function updateAppIntroHTML(apps) {
  const introPath = './app-intro.html';
  if (!fs.existsSync(introPath)) {
    console.log('⚠️  app-intro.html が見つかりません。スキップします。');
    return;
  }
  let html = fs.readFileSync(introPath, 'utf-8');

  // ── SEOタグを丸ごと整備(canonical/OGP/Twitter Card が未設定だったため追加) ──
  html = ensureAppIntroSEOTags(html);


  // カテゴリラベル
  const catLabels = { gakushu: '✏️ 学習アプリ', ninchi: '🧠 認知支援', jiritsu: '🎯 自立活動', sousaku: '🎨 創作表現' };
  const catOrder = ['gakushu', 'ninchi', 'jiritsu', 'sousaku'];

  // カテゴリ別にグループ化し、各カテゴリ内で order を「真の順位」として並べる
  const byCat = {};
  for (const app of apps) {
    const k = CAT_MAP[app.category] || app.category;
    if (!byCat[k]) byCat[k] = [];
    byCat[k].push(app);
  }
  const sortedApps = [];
  for (const cat of catOrder) {
    if (byCat[cat]) sortedApps.push(...sortAppsByOrder(byCat[cat]));
  }
  for (const cat of Object.keys(byCat)) {
    if (!catOrder.includes(cat)) sortedApps.push(...sortAppsByOrder(byCat[cat]));
  }

  // panel-all の中身を生成
  let currentCat = '';
  let cardsHTML = '';
  for (const app of sortedApps) {
    const appCatKey = CAT_MAP[app.category] || app.category;
    if (appCatKey !== currentCat) {
      currentCat = appCatKey;
      cardsHTML += `\n    <div class="cat-label">${catLabels[currentCat] || currentCat}</div>`;
    }
    // generateIntroCard 内で app._themeClass / _dynamicTheme を直接書き込むため
    // シャローコピー({...app}) ではなく元の参照を渡す。catKeyは generateIntroCard 内で再計算される
    cardsHTML += generateIntroCard(app);
  }

  // panel-all の開始〜終了を置き換え
  const startMarker = '<div class="tab-panel active" id="panel-all" role="tabpanel">';
  const endMarker   = '</div><!-- /panel-all -->';
  const start = html.indexOf(startMarker);
  const end   = html.indexOf(endMarker) + endMarker.length;
  if (start === -1 || end < endMarker.length) {
    console.log('⚠️  app-intro.html の panel-all が見つかりません。スキップします。');
    return;
  }
  const newPanel = `${startMarker}${cardsHTML}\n\n  ${endMarker}`;
  html = html.slice(0, start) + newPanel + html.slice(end);

  // ── タブカウントを自動更新 ──
  // 各カテゴリの件数を計算
  const counts = { all: apps.length, gakushu: 0, ninchi: 0, jiritsu: 0, sousaku: 0 };
  for (const a of apps) {
    const k = CAT_MAP[a.category] || a.category;
    if (counts[k] !== undefined) counts[k]++;
  }
  // <button class="tab-btn ..." data-tab="XXX" ...><span class="tab-icon">...</span>...<span class="tab-count">N</span></button>
  // の N を置換。button要素内の data-tab に限定するため<button までを含めて厳密にマッチ
  let countUpdated = 0;
  for (const [tab, n] of Object.entries(counts)) {
    const re = new RegExp(
      `(<button[^>]*data-tab="${tab}"[^>]*>[\\s\\S]*?<span class="tab-count">)\\d+(</span>)`,
      'g'
    );
    const before = html;
    html = html.replace(re, `$1${n}$2`);
    if (html !== before) countUpdated++;
  }

  // ── 動的テーマCSS注入(新規アプリ用) ──
  const themeRules = [];
  for (const app of sortedApps) {
    if (!app._dynamicTheme) continue;
    const base = app.iconColor || '#5B3FD4';
    const h = hexToHue(base);
    const bgD    = hslToHex(h, 0.55, 0.74);
    const border = hslToHex(h, 0.50, 0.62);
    const tagBg  = hslToHex(h, 0.65, 0.94);
    const tagFg  = hslToHex(h, 0.45, 0.32);
    const btnA   = hslToHex(h, 0.55, 0.58);
    const btnB   = hslToHex(h, 0.55, 0.42);
    const cls = app._themeClass;
    themeRules.push(`  .${cls} .intro-card-header::before { background: linear-gradient(90deg, ${border}, ${bgD}); }`);
    themeRules.push(`  .${cls} .intro-tag { background: ${tagBg}; color: ${tagFg}; }`);
    themeRules.push(`  .${cls} .intro-launch-btn { background: linear-gradient(135deg, ${btnA}, ${btnB}); color: white; }`);
  }
  const themeCSS = themeRules.join('\n');
  const dynStart = '<style id="dynamic-theme-css">';
  const dynEnd   = '</style><!-- /dynamic-theme-css -->';
  const block    = `${dynStart}\n${themeCSS}\n${dynEnd}`;
  const existIdx = html.indexOf(dynStart);
  if (existIdx !== -1) {
    const tailIdx = html.indexOf(dynEnd, existIdx) + dynEnd.length;
    html = html.slice(0, existIdx) + block + html.slice(tailIdx);
  } else if (themeCSS) {
    const headEnd = html.indexOf('</head>');
    if (headEnd !== -1) html = html.slice(0, headEnd) + '\n' + block + '\n' + html.slice(headEnd);
  }

  // VS除去は廃止(絵文字を壊すため)
  // ── ファビコン注入 ──
  const favRes2 = injectFavicon(html);
  html = favRes2.html;
  // ── 教材一覧の構造化データ(ItemList/LearningResource)を注入 ──
  html = injectStructuredDataBlock(html, buildMaterialsItemListJsonLd(apps, 'アプリ紹介 教材一覧'), 'APPINTRO');
  fs.writeFileSync(introPath, html, 'utf-8');
  console.log('✅ app-intro.html の panel-all を更新しました');
  console.log(`✅ app-intro.html のタブカウントを更新: all=${counts.all}, 学習=${counts.gakushu}, 認知=${counts.ninchi}, 自立=${counts.jiritsu}, 創作=${counts.sousaku}`);
  if (themeCSS) console.log(`✅ app-intro.html に新規アプリ用のテーマCSSを動的注入 (${themeRules.length}ルール)`);
  if (favRes2.action !== 'skipped') console.log(`✅ app-intro.html にファビコンを ${favRes2.action}`);
}

// ============================================================
//  5. index.html の 更新履歴(CHANGELOG)を自動更新
//  ・apps-data.json の各アプリに releaseDate (YYYY-MM-DD) があれば
//    「YYYY年M月D日 「タイトル」を公開しました」を自動追加
//  ・MANUAL_CHANGELOG に手動エントリーを書けば、それも一緒に表示
//  ・全エントリーを日付の新しい順にソート
// ============================================================
// details（任意）: 「バグを修正しました」だけでは何が直ったか分からないため、
//   修正箇所を配列で書くと、更新履歴上でクリックすると開く内訳として表示される。
//   例: details: ["音が鳴らない問題を修正", "設定が保存されない問題を修正"]
// app（任意、CHANGELOG-SAME-DAY-APP-GROUP-1）: その記録が1つのアプリだけについての
//   ものなら apps-data.json の id を書く（例: app: "ringo-potton-app"）。未知の id は
//   生成時にエラーで止まる。同じ日付・同じ app の記録が2件以上あると、トップページでは
//   「「<アプリ名>」を更新しました」の1行にまとめ、タップで各原文（種別つき）を開く。
//   1件だけ、または app の無い記録の表示は従来どおり。text は書き換えない。
const MANUAL_CHANGELOG = [
  // オフライン対応 束Aの公開。文案はユーザー承認済み(Nishio 2027-01-02)・一字も変えない。見出し19字・詳細82字
  { date: "2027-01-02", type: "update", text: "オフラインで使える準備を確実にしました", details: [
    "学習のきろくに必要な部品を先に保存し、ホーム画面とSafariで記録の保存場所が分かれることを案内に追加しました。更新履歴だけの変更では更新のお知らせを出しません。"
  ], verbatim: true },
  // apple-design監査 残り候補の直しの公開。文案はユーザー承認済み(Nishio 2027-01-01)・一字も変えない。見出し27字・詳細98字
  { date: "2027-01-01", type: "update", text: "なぞり書きとかたちをあわせようの操作をさらに直しました", details: [
    "かたちをあわせようで、正解や不正解のあと待たずに次を押せるようになりました。なぞり書きではページ送りと色のボタンを大きくし、枠の外へ出ても線が切れにくくしました。動きを少なくする設定も足しました。"
  ], verbatim: true },
  // はんばいかい レジの画面の重なり直しの公開。文案はユーザー承認済み(Nishio 2027-01-01)・一字も変えない。見出し22字・詳細68字
  { date: "2027-01-01", type: "update", text: "はんばいかい レジの画面の重なりを直しました", details: [
    "はんばいかい レジで、画面の端のボタンが店名や見出しのボタンに重なって見えることがありました。余白を調整して、重ならないようにしました。"
  ], verbatim: true },
  // タイムタイマーとはんばいかい レジの紹介画像の撮り直しの公開。文案はユーザー承認済み(Nishio 2027-01-01)・一字も変えない。見出し21字・詳細56字
  { date: "2027-01-01", type: "update", text: "紹介ページの画像を現在の画面に合わせました", details: [
    "タイムタイマーとはんばいかい レジの紹介ページの画像を、現在の画面で撮り直しました。教材の使い方は変わりません。"
  ], verbatim: true },
  // みーつけた 隠れ場所ボタンが記録画面を覆う問題の修正の公開。文案はユーザー承認済み(Nishio 2027-01-01)・一字も変えない。見出し22字・詳細87字
  { date: "2027-01-01", type: "update", text: "みーつけたの記録画面が隠れないようにしました", details: [
    "みーつけたで、隠れ場所の雲が記録画面の「せっていにもどる」を覆って押せなくなることがありました。設定や記録の画面が手前に出るように直しました。遊び画面の見え方は変わりません。"
  ], verbatim: true },
  // apple-design 改善 上位3点(なぞり書き・かたちをあわせよう)の公開。文案はユーザー承認済み(Nishio 2027-01-01)・一字も変えない。見出し24字・詳細88字
  { date: "2027-01-01", type: "update", text: "なぞり書きとかたちをあわせようの操作を直しました", details: [
    "なぞり書きで「できた！」を素早く2回押してもページが飛ばなくなりました。かたちをあわせようでは、形の端をつかんでも飛ばず、押した瞬間に枠が変わって反応が分かるようになりました。"
  ], verbatim: true },
  // 周辺ボタン共通化 束5(設定の「がめんの ボタン」)の公開。文案はユーザー承認済み(Nishio 2026-12-31)・一字も変えない。見出し20字・詳細102字
  { date: "2026-12-31", type: "update", text: "画面のボタンを薄く・隠せるようにしました", details: [
    "アクセシビリティ設定の「がめんの ボタン」で、周辺ボタンを「ふつう／うすく／かくす」から選べるようになりました。刺激や気の逸れを減らしたいときに使えます。既定は「ふつう」で、今までの見え方は変わりません。"
  ], verbatim: true },
  // 周辺ボタン共通化 束2(つかいかたボタンの共通化)の公開。文案はユーザー承認済み・一字も変えない。
  // 周辺ボタンの共通化 束3(独自ボタンへの目印とロック信号、設定ロックの見分け直し)の公開。文案はユーザー承認済み・一字も変えない。
  // 周辺ボタン共通化 束4(走査候補の統一)の公開。文案はユーザー承認済み
  { date: "2026-12-31", type: "update", text: "スイッチ操作の土台を整えました", details: [
    "スイッチで選ぶときの候補の扱いを、全教材でそろえる土台を進めました。"
  ], verbatim: true },
  { date: "2026-12-30", type: "update", text: "教材画面の土台をさらに整えました", details: [
    "周辺ボタンの扱いを全教材でそろえる土台を進めました。タイムタイマーの設定の鍵は、歯車の絵にして見分けやすくしました。"
  ], verbatim: true },
  { date: "2026-12-30", type: "update", text: "つかいかたボタンの土台を整えました", details: [
    "18教材の「つかいかた」ボタンの仕組みをそろえました。ボタンの場所や、開く説明は、これまでどおりです。"
  ], verbatim: true },
  // 周辺ボタンの共通化 束0・束1(共通基盤、UIは出さない)の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-29", type: "update", text: "教材画面の土台を整えました", details: [
    "周辺ボタンの扱いを全教材でそろえるための土台を入れました。画面の見え方や使い方は、これまでどおりです。"
  ], verbatim: true },
  // トップページ「すべて」の重複解消の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-29", type: "update", text: "トップページの教材一覧を見やすくしました", details: [
    "分類で「すべて」を選んだとき、同じ教材一覧が上下に重なって表示されないようにしました。検索や目的での絞り込みのときは、これまでどおり一覧が表示されます。"
  ], verbatim: true },
  // なぞり書き紹介ページの画面イメージと見出し2か所を今の画面にそろえる。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-27", type: "update", text: "なぞり書きの紹介ページの画面イメージを今の画面にそろえました", details: [
    "なぞり書きの紹介ページの画面イメージが、記録の入口を移す前の画面のままでした。今の画面で撮り直し、見出しの言葉も設定の中の「この教材の きろく」にそろえました。教材の動きと記録は今までどおりです。"
  ], verbatim: true },
  // 記録の鍵 第1段階(端末共通の「きろくの あんしょうばんごう」)の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-27", type: "update", text: "学習のきろくに、端末共通のあんしょうばんごうを設定できるようになりました", details: [
    "記録を見る・消す・CSVで持ち出すときに使える端末共通の「きろくの あんしょうばんごう」（4桁）を設定できるようにしました。設定しない端末では今までどおりです。ぼうさいとなぞり書きの最初の「1234」の鍵はなくなり、必要な場合は設定してください。変えていた鍵は開けたあとに切り替えを案内します。"
  ], verbatim: true },
  // タイムタイマーの音量と音選択の改善の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-23", type: "update", text: "タイムタイマーの音を大きくし、選びやすくしました", details: [
    "タイムタイマーの終了音の大きさを「ちいさい・ふつう・おおきい」の3段階で選べるようにしました。音のボタンを押すと、その音がすぐに鳴って確かめられます。設定ロック中は、スイッチ走査やキーボードでも設定を変えられないようにしました。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(束4d ほうこうとばしょの入口移動とパスワードの変更機能)の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-19", type: "update", text: "ほうこうとばしょの記録の入口を設定の中にそろえました", details: [
    "ホームにあった「せんせいモード」の入口を、設定の中の「この教材の きろく」にそろえました。入口を押すとパスワードの画面が出て、パスワードは設定の中の「パスワードを かえる」から変えられます。記録の中身とCSVは今までどおりです。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(束4c なぞり書きの入口移動とパスコードの変更機能)の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-17", type: "update", text: "なぞり書きの記録の入口を設定の中にそろえました", details: [
    "タブにあった記録の入口を、設定の中の「この教材の きろく」にそろえました。入口を押すとパスコードの画面が出て、パスコードは設定で変えられるようになりました。記録の中身とCSVは今までどおりです。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(束4b ぼうさいたいけんの入口移動と暗証番号の変更機能)の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-16", type: "update", text: "ぼうさいたいけんの記録の入口を設定の中にそろえました", details: [
    "先生用のタブにあった記録の入口を、設定の中の「この教材の きろく」にそろえました。入口を押すと暗証番号の画面が出て、暗証番号は設定で変えられるようになりました。記録の中身とCSVは今までどおりです。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(束4a とけいの入口＋表示の▼と「とじる」の見た目)の公開。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-16", type: "update", text: "とけいの記録の入口を設定の中にそろえ、記録の表示を見やすくしました", details: [
    "とけいに「せってい」を作り、設定の中の「この教材の きろく」から記録を見られるようにしました。記録の過程が開く行には「▼」を付け、記録画面の「とじる」の見た目もそろえました。記録の中身とCSVは今までどおりです。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(束3 設定内一覧型5教材+さわってひろがる)の公開。設定の中に並んでいた記録の一覧を、設定の中の「この教材の きろく」から開く形に。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-16", type: "update", text: "6教材の記録の入口を設定の中にそろえました", details: [
    "設定の中に直接並んでいた記録の一覧を、設定の中の「この教材の きろく」から開く形にそろえ、さわってひろがるの入口の文言も同じ形に合わせました。記録の中身とCSVは今までどおりです。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(束2b 自前モーダル型5教材)の公開。開始画面・ヘッダー・お会計パネルの記録入口を外し、設定の中の「この教材の きろく」へ。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-15", type: "update", text: "5教材の記録の入口を設定の中にそろえました", details: [
    "遊びの画面や開始画面の「きろくをみる」を外し、設定の中の「この教材の きろく」から記録を見られるようにしました。つかいかたの案内も新しい入口に合わせました。記録の中身とCSVは今までどおりです。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(束2a 共有ビューア型7教材)の公開。遊びの画面の「きろく」を外し、設定の中の「この教材の きろく」へ。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-15", type: "update", text: "7教材の記録の入口を設定の中にそろえました", details: [
    "遊びの画面の「きろく」を外し、設定の中の「この教材の きろく」から記録を見られるようにしました。もぐらたたきの統計は記録画面の上部に残り、どっちがいい？のCSVはほかの教材と同じ形になりました。"
  ], verbatim: true },
  // 記録入口の統一 第1段階(ひらがな・カタカナ・すうじ)の公開。「きろく」タブを外し、設定の中の「この教材の きろく」へ。文案はユーザー承認済み・一字も変えない。
  { date: "2026-12-15", type: "update", text: "ひらがな・カタカナ・すうじの記録の入口を設定の中にそろえました", details: [
    "遊びのタブから「きろく」を外し、設定の中の「この教材の きろく」から記録を見られるようにしました。記録の中身とCSVは今までどおりです。"
  ], verbatim: true },
  // 学習のきろく 過程記録 Phase E の公開(おかねのおべんきょう: 構造化した過程の行/キャッシュレス: 設定の中の「この教材の きろく」と過程の行・CSV)。文案はユーザー承認済み・一字も変えない。app は付けない(複数教材のため)。
  { date: "2026-12-14", type: "update", text: "おかねとキャッシュレスの記録に過程が残るようになりました", details: [
    "おかねのおべんきょうでは、選んだ金額と正解の金額が問題ごとに残ります。キャッシュレスでは、入れ直しの回数などが設定の中の「この教材の きろく」から見られるようになりました。"
  ], verbatim: true },
  // すごろくの記録の読みやすさ直しの公開(過程の見出しを「さいころを ふった じゅんばん」に・順位の行を帯と太字で過程と見分けやすく・過程の行の余白を広げた。文案はユーザー承認済み・一字も変えない)。app は付けない(同日の他のすごろく項目と同じ扱い)。
  { date: "2026-12-14", type: "update", text: "すごろくの記録を読みやすくしました", details: [
    "すごろくの学習のきろくで、さいころをふった順番が分かりやすくなり、最終順位が帯と太字で見分けられるようになりました。"
  ], verbatim: true },
  // すごろくの「きろく」ボタンの配置直し(ゲーム画面では出さず開始・結果画面だけ)・画面下部の重なり直し・最終順位の記録追加の公開(2026-12-13 JST)。利用者から「iPadの横向き・45分(48マス)で、マス目と記録ボタンが重なる。記録に最終順位がない」との報告があったため。1つの教材についての更新だが、同じ日の Phase D と同様に app は付けず(文案はユーザー承認済みの verbatim)、type は "update"。
  { date: "2026-12-13", type: "update", text: "すごろくの記録ボタンを見やすくし、最終順位も残るようにしました", details: [
    "すごろくで、遊んでいる画面では記録ボタンを出さず、開始画面と結果画面で見られるようにしました。画面下部の重なりも直し、記録にはゴールした順の最終順位が残るようになりました。"
  ], verbatim: true },
  // 「学習のきろく」過程記録 Phase D(じゅんばんにみよう・どっちがいい？・みるとひろがる・さわってひろがる・さかなつり・りんごポットン・もぐらたたき)の公開(2026-12-13 JST)。Phase A・B・Cに続き、結果だけでなく過程を残すという利用者の相談を、参加の過程を見せたい7教材へ広げたため。7教材にまたがるため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-13", type: "update", text: "7つの教材で、参加の過程が学習のきろくに残るようになりました", details: [
    "じゅんばんにみよう・どっちがいい？・みるとひろがる・さわってひろがる・さかなつり・りんごポットン・もぐらたたきで、選んだものや進み方、反応の様子を記録し、教材と共通の学習のきろく、CSVで振り返れるようにしました。"
  ], verbatim: true },
  // 「学習のきろく」過程記録 Phase C(じこくひょう・すごろく・カップゲーム)の公開(2026-12-13 JST)。Phase A・Bに続き、結果だけでなく過程を残すという利用者の相談を、記録のなかった3教材へ広げたため。3教材にまたがるため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-13", type: "update", text: "じこくひょう・すごろく・カップゲームにも学習のきろくが残るようになりました", details: [
    "じこくひょうは問題ごとに選んだ答えとヒントの段階を、すごろくは手番ごとのさいころと進み方を、カップゲームは試行ごとに選んだカップと正解を記録し、教材と共通の学習のきろく、CSVで振り返れるようにしました。"
  ], verbatim: true },
  // 「学習のきろく」過程記録 Phase B(じゃんけん・ぼうさい・みーつけた)の公開(2026-12-12 JST)。Phase A・パイロットに続き、結果だけでなく過程を残すという利用者の相談を3教材へ広げたため。複数の教材にまたがる更新のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-12", type: "update", text: "じゃんけん・ぼうさい・みーつけたの記録で、答えるまでの過程が見えるようになりました", details: [
    "じゃんけんとぼうさいは問題ごとに選んだ答えと正解を、みーつけたは試行ごとに選んだ場所と見つけるまでの時間を記録し、教材と共通の学習のきろく、CSVで振り返れるようにしました。"
  ], verbatim: true },
  // 「学習のきろく」過程記録 Phase A(すうじ・マッチング・レジ)の公開(2026-12-12 JST)。パイロット(とけい・しりとり)に続き、結果だけでなく過程を残すという利用者の相談を3教材へ広げたため。3つの教材と共通画面にまたがる変更のため app は付けない。文案はユーザー承認済みで一字も変えない(verbatim)、type は "update"。
  { date: "2026-12-12", type: "update", text: "すうじ・マッチング・レジの記録で、答えるまでの過程が見えるようになりました", details: [
    "すうじとマッチングは問題ごとに選んだ組み合わせと何回目でできたかを、レジは会計までの操作の流れを記録し、教材と共通の学習のきろく、CSVで振り返れるようにしました。"
  ], verbatim: true },
  // 「学習のきろく」過程記録パイロット(とけい・しりとり、結果画面の表の「しゅるい」列修正を含む)の公開(2026-12-12 JST)。利用者の相談「結果よりも過程が大切。間違えたらどこで間違えたかまで記録してほしい」を受けたため。2つの教材と共通画面にまたがる変更のため app は付けない。文案はユーザー承認済みで一字も変えない(verbatim)、type は "update"。
  { date: "2026-12-12", type: "update", text: "とけいとしりとりの記録で、答えるまでの過程が見えるようになりました", details: [
    "問題ごとに選んだ答えと何回目でできたかを記録し、教材と共通の学習のきろく、CSVで振り返れるようにしました。",
    "あわせて、とけいの結果画面の表で問題の種類が正しく表示されるよう直しました。"
  ], verbatim: true },
  // 「みるとひろがる」のおもちゃの大きさ設定と音量そろえの公開(2026-12-11 JST)。利用者から「イラストのサイズが小さい。タッチした時の音もかなり小さい」との指摘があったため。1つの教材についての変更のため app を付ける。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-11", type: "update", app: "miru-hirogaru-app", text: "「みるとひろがる」で、おもちゃを大きくし、音も聞き取りやすくしました", details: [
    "設定でおもちゃの大きさを3段階から選べるようにし、はじめの大きさを大きくしました。音はおもちゃごとに聞き取りやすい大きさにそろえました。"
  ], verbatim: true },
  // すごろくの設定ボタン(歯車)を左下へ移した修正の公開(2026-12-11 JST)。利用者から「さいころをふるボタンを押しても設定ボタンが反応してしまう」との報告があったため。1つの教材についての変更のため app を付ける。文案はユーザー承認済みで一字も変えない(verbatim)。
  { date: "2026-12-11", type: "update", app: "sugoroku-app", text: "すごろくで、さいころボタンと設定ボタンが重ならないようにしました", details: [
    "設定ボタンを左下へ移し、さいころをふるボタンを押し間違えずに押せるようにしました。"
  ], verbatim: true },
  // トップページ「まずはこの6教材から」への選定理由の一文の追加の公開(2026-12-11 JST)。トップページ全体の更新のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-11", type: "update", text: "トップページの「まずはこの6教材から」に、選んだ理由を添えました", details: [
    "トップページで最初に出る6教材の下に、どう選んだかを伝える一文を添えました。検索でよく見つけられている教材と、視線入力の教材を集めていることが分かるようになりました。"
  ], verbatim: true },
  // トップページの着地修正2件(「教材をさがす」「プライバシーポリシー」)の公開(2026-12-10 JST)。トップページ全体の変更のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-10", type: "update", text: "トップページのリンクを押したとき、行き先の見出しが隠れないようにしました", details: [
    "トップページの「教材をさがす」や「プライバシーポリシー」のリンクを押したとき、行き先の見出しや入力欄が画面上部の帯の裏に隠れないようにしました。押した先がすぐ見えるようになります。"
  ], verbatim: true },
  // 「かたちをあわせよう」のパズル1画面レイアウト修正の公開(2026-12-10 JST)。1つの教材についての変更のため app を付ける。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-10", type: "update", app: "katachi-awase-app", text: "「かたちをあわせよう」のパズルで、見本と下絵とピースが1画面に収まるようにしました", details: [
    "「かたちでつくろう」で、おてほんと下絵とピースがスクロールなしで見えるようになりました。おてほんを見ながら、ピースをつかんで重ねられます。画面の大きさに合わせて下絵の大きさが変わります。"
  ], verbatim: true },
  // 「かたちをあわせよう」のパズル重ね判定修正の公開(2026-12-10 JST)。1つの教材についての変更のため app を付ける。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-10", type: "update", app: "katachi-awase-app", text: "「かたちをあわせよう」のパズルで、図形を重ねてはめやすくしました", details: [
    "「かたちでつくろう」で、図形を下絵に重ねるとはまるようにしました。ドラッグ中の図形は下絵と同じ大きさになり、重なると下絵に吸い付いて輪郭が太く色づきます。指を離す前に、合ったことが分かるようになりました。"
  ], verbatim: true },
  // スイッチ・視線入力のガイドへの「さかなつり」「りんごポットン」追加の公開(2026-12-10 JST)。サイト横断の変更のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-10", type: "update", text: "スイッチ・視線入力のガイドに「さかなつり」と「りんごポットン」を追加しました", details: [
    "スイッチや視線で使える教材を探すガイドページに、2つの教材を追加しました。「さかなつり」ははじめの一歩の教材として、「りんごポットン」は学習・生活スキルの教材として紹介しています。"
  ], verbatim: true },
  // DAQS(自動品質管理)最小構成 Phase 1 の公開(2026-12-09 JST)。内部の整備のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-09", type: "update", text: "教材の品質を、自動で確かめる仕組みを整えました。", details: [
    "教材の点検を自動で続けられるようにし、新しい問題が見つかったときに気づける仕組みを整えました。"
  ], verbatim: true },
  // 「スケジュール」の読み込み安全化の公開(2026-12-09 JST)。app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-09", type: "update", text: "スケジュールの読み込みを安全にしました", details: [
    "ファイルから予定を読み込むときに、内容を確認してから読み込めるようにしました。"
  ], verbatim: true },
  // 「なぞり書き」「すごろく」「SST」「とけい」の紹介文更新の公開(2026-12-08 JST)。サイト横断の変更のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-08", type: "update", text: "「なぞり書き」「すごろく」「SST」「とけい」の紹介文を更新しました", details: [
    "4つの教材の紹介ページで、タイトルと説明文、使い方の案内を見直しました。検索で見つけやすくし、教材の内容や難易度の段階が正しく伝わるようにしました。",
    "教材の動作は変わっていません。"
  ], verbatim: true },
  // トップページの見出しの着地位置の修正の公開(2026-12-08 JST)。サイト全体の変更のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-08", type: "update", text: "トップページの見出しの着地位置を直しました", details: [
"「教材の一覧を飛ばす」や目的のボタン、お問い合わせのリンクから移動したときに、見出しが画面上部の固定バーに隠れないよう、着地する位置を調整しました。"
], verbatim: true},
  // 「ぼうさいたんけんたい」Phase B-1(入口と表示の整理)の公開(2026-12-06 JST)。見出し＋詳細の形式。app は付けない。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-06", type: "update", text: "「ぼうさいたんけんたい」の入口と表示を更新しました", details: [
    "最初の画面に「もしものとき、どこにいる？」の入口を置き、場所から場面を選べるようにしました。学ぶ順番の案内と「つぎは」の導線を足し、進み具合は％ではなく数えた数で示すようにしました。たいけんとクイズの正解の位置も散らしました。"
  ], verbatim: true },
  // トップページ「すべての教材」(ねらい別の全教材一覧)の公開(2026-12-06 JST)。サイト全体の変更のため app は付けない。文案はユーザー承認済みの verbatim、type は "update"。同日のキャッシュレス記録とは対象が異なる別記録
  { date: "2026-12-06", type: "update", text: "トップページに「すべての教材」の一覧を追加しました", details: [
    "トップページに、教材40本を「ねらい」ごとに分けた一覧を置きました。アイコンと教材名をタップすると、それぞれの教材のページに進みます。「おえかきひろば」は、探し方の中でも「つくる・表現する」の仲間に入りました。"
  ], verbatim: true },
  // 「キャッシュレス」の公開(2026-12-06 JST、公開予定日。公開日がずれる場合は日付だけを直す)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim、type は新規教材の "new"。
  { date: "2026-12-06", type: "new", app: "cashless-app", text: "「キャッシュレス」を公開しました", details: [
    "スマホで おかねを はらう ながれを、れんしゅう用の おかねで たいけんできる 教材です。バーコード・QRコード・ともだちへの そうきん・ばんごう（ワンタイムパスワード）・チャージの 5つの たいけんが あります。2だいの タブレットで、ほんとうに コードを みせたり カメラで よんだり する れんしゅうも できます。ほんものの おかねは うごきません。"
  ], verbatim: true },
  // 「ぼうさいたんけんたい」Phase A-2(クイズ・チェックの文の見直し、クイズ記録の重複の修正)の公開(2026-12-05 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim。app は付けない
  { date: "2026-12-05", type: "update", text: "「ぼうさいたんけんたい」を更新しました", details: [
    "「ぼうさいたんけんたい」のクイズとチェックの文を、公的な資料に合わせて見直しました。クイズの記録が重なる問題も直しました"
  ], verbatim: true },
  // 「じこくひょう」Phase 1-B(間違えたときの段階ヒント・「いまの じかんを つかう」)の公開(2026-12-03 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim。同日の Phase 1-A の記録とは独立した別記録(1-A分は書き換えない)
  { date: "2026-12-03", type: "update", app: "timetable-app", text: "「じこくひょう」を更新しました", details: [
    "まちがえたときは、ヒントが少しずつ出るようにしました。「つぎの バス・でんしゃ」も、いまの時刻から探せるようになりました"
  ], verbatim: true },
  // 「じこくひょう」Phase 1-A(行き先から始める入口・スイッチ操作でも行き先を選べる)の公開(2026-12-03 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim。同日の日付まとめの記録とは独立した別記録
  { date: "2026-12-03", type: "update", app: "timetable-app", text: "「じこくひょう」を更新しました", details: [
    "「じこくひょう」を、行き先を選ぶところから始められるようにしました。スイッチ操作でも行き先が選べるようになりました"
  ], verbatim: true },
  // トップページの更新履歴の表示改善(同じ日の更新を日付ごとにまとめ、日付とバッジの繰り返しを減らした)の公開(2026-12-03 JST)。1行の記録。文案はユーザー承認済みの verbatim
  { date: "2026-12-03", type: "update", text: "トップページの更新履歴で、同じ日の更新を日付ごとにまとめて見やすくしました", verbatim: true },
  // 「しりとりあそび」の単語と絵(絵文字)の全件見直し(通常単語19件・絵文字のみ5件・ひっかけ単語9件の差し替え)の公開(2026-12-02 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-12-02", type: "update", text: "「しりとりあそび」を更新しました", details: [
    "「しりとりあそび」のことばと絵の組み合わせを見直し、絵に合わないことばを入れ替えました"
  ], verbatim: true },
  // 「じこくひょう」の読み上げ修正(共通の「選択・タップの読み上げ」がオンなら、独自設定「じどう よみあげ」がオフでも、バス時刻・シナリオ・問題文・正誤を読む。読み上げ初期オフ6本の修正の6本目) の公開(2026-12-01 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(2026-12-01 のスケジュール以降の記録と同じ構造)。
  { date: "2026-12-01", type: "update", text: "「じこくひょう」を更新しました", details: [
    "「じこくひょう」で、設定の読み上げをオンにするとバスの時刻やシナリオの文が読み上げられるようになりました"
  ], verbatim: true },
  // 「なぞり書き練習ツール」の読み上げ修正(共通の「選択・タップの読み上げ」がオンなら、独自設定「自動読み上げ」がオフでも練習文字などを読む。読み上げ初期オフ6本の修正の5本目) の公開(2026-12-01 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(2026-12-01 のスケジュール以降の記録と同じ構造)。
  { date: "2026-12-01", type: "update", text: "「なぞり書き」を更新しました", details: [
    "「なぞり書き」で、設定の読み上げをオンにすると練習する文字が読み上げられるようになりました"
  ], verbatim: true },
  // 「はんばいかい レジ」の読み上げ修正(共通の「選択・タップの読み上げ」がオンなら、独自設定「商品代金の読み上げ」がオフでも商品を選んだときに値段を読む。合計・おつりは対象外。読み上げ初期オフ6本の修正の4本目)の公開(2026-12-01 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(2026-12-01 のスケジュール・視線キーボードの記録と同じ構造)。
  { date: "2026-12-01", type: "update", text: "「はんばいかい レジ」を更新しました", details: [
    "「はんばいかい レジ」で、設定の読み上げをオンにすると選んだ商品が読み上げられるようになりました"
  ], verbatim: true },
  // 「視線キーボード」の読み上げ修正(共通の「選択・タップの読み上げ」がオンなら、独自設定がオフでも入力した文字を読む。読み上げ初期オフ6本の修正の3本目)の公開(2026-12-01 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(2026-12-01 のスケジュールの記録と同じ構造)。
  { date: "2026-12-01", type: "update", text: "「視線キーボード」を更新しました", details: [
    "「視線キーボード」で、設定の読み上げをオンにすると選んだ文字が読み上げられるようになりました"
  ], verbatim: true },
  // 「スケジュール」の案内表示の修正(未定義だった esc の定義追加で「いまやっていること／次は」の案内が出るようになった件と、残り時間の「○時間○分」表示)の公開(2026-12-01 JST)。見出し＋詳細の形式。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(既存の見出し＋詳細の記録の慣例どおり)。
  { date: "2026-12-01", type: "update", text: "スケジュールアプリを更新しました", details: [
    "「いまやっていること」と「次は」の案内が表示されるようになりました",
    "残り時間が長いときは、「あと○時間○分」の形で表示されます"
  ], verbatim: true },
  // 「スケジュール」の読み上げ修正(共通の「選択・タップの読み上げ」がオンなら、独自設定がオフでも「みる」タブで項目の読み・時間・場所を読む。読み上げ初期オフ6本の修正の2本目)の公開(2026-11-30 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-30", type: "update", app: "schedule-app", text: "「スケジュール」で、設定の読み上げをオンにすると予定の項目が読み上げられるようになりました", verbatim: true},
  // 「コミュニケーションボード」の読み上げ修正(共通の「選択・タップの読み上げ」がオンなら、独自設定がオフでもカードの言葉を読む。読み上げ初期オフ6本の修正の1本目)の公開(2026-11-30 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-30", type: "update", app: "kimochi-board", text: "「コミュニケーションボード」で、設定の読み上げをオンにするとカードの言葉が読み上げられるようになりました", verbatim: true},
  // 「かたちをあわせよう」の「つくろう」デザイン改善(KPD-1/KPD-2: 場面・輪郭と影・全20テーマの細部・完成画面・完成の音・「★できた」の印)の公開(2026-11-29 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-29", type: "update", app: "katachi-awase-app", text: "「かたちをあわせよう」の「つくろう」の絵を新しくしました。完成すると細かいところが現れて、音も鳴ります", verbatim: true},
  // なぞり判定「やさしく」の緩和(Phase T6-A。追加の合格経路 Smooth Path と到達 0.50/0.50、ひらがな・カタカナ両方)の公開(2026-11-29 JST)。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(2つの教材にまたがる記載)。
  { date: "2026-11-29", type: "update", text: "「ひらがな まなぼう！」と「カタカナ」のなぞりの判定「やさしく」を、もう少しやさしくしました", verbatim: true},
  // 流入元識別 B(詳細ページ 39 件への Google Analytics 設置とプライバシー文言の更新)の公開(2026-11-27 JST)。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(サイト全体の記載)。
  { date: "2026-11-27", type: "update", text: "プライバシーポリシーを一部更新しました", verbatim: true},
  // りんごポットンの説明文の追記(詳細ページの「主な機能」と一覧カードの説明文)の公開(2026-11-26 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-26", type: "update", app: "ringo-potton-app", text: "「りんごポットン」の説明に「レベルアップ」などの機能を追加しました", verbatim: true},
  // りんごポットン レベルアップ組み合わせ(A＋B「2しゅるい ぴったり」)の公開(2026-11-26 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-26", type: "update", app: "ringo-potton-app", text: "「りんごポットン」に「レベルアップ（2しゅるい ぴったり）」を追加しました", verbatim: true},
  // りんごポットン レベルアップ Phase 3(A「くだものを 2 しゅるい」)の公開(2026-11-25 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-25", type: "update", app: "ringo-potton-app", text: "「りんごポットン」に「レベルアップ（くだものを 2 しゅるい）」を追加しました", verbatim: true},
  // 小物まとめ(孤立ファイル cooking.html の削除、manifest テストの期待値の導出形への変更)の公開(2026-11-25 JST)。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(サイト全体の記載)。
  { date: "2026-11-25", type: "update", text: "サイトの内部の整理を行いました", verbatim: true},
  // りんごポットン「おおめから ぴったり」の依頼音声の読み修正(音声10本の差し替え)の公開(2026-11-25 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-25", type: "update", app: "ringo-potton-app", text: "「りんごポットン」の「おおめから ぴったり」の声の読み方を直しました", verbatim: true},
  // りんごポットン レベルアップ Phase 1(レベルアップボタン＋「おおめから ぴったり」)の公開(2026-11-24 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-24", type: "update", app: "ringo-potton-app", text: "「りんごポットン」に「レベルアップ（おおめから ぴったり）」を追加しました", verbatim: true},
  // カテゴリー変更 段階2(「目的から探す」のデータ連動化)の公開(2026-11-22 JST)。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(サイト全体の記載)。
  { date: "2026-11-22", type: "update", text: "「目的から探す」のボタンが、教材のデータと連動するようになりました", verbatim: true},
  // ❓の説明文の直し 第1弾(7教材の「設定への行き方」の案内)の公開(2026-11-21 JST)。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(複数教材にまたがる記載)。
  { date: "2026-11-21", type: "update", text: "アプリの設定の開き方の説明を、実際の画面に合わせました", verbatim: true},
  // とけいの a11y 記載の修正の公開(2026-11-21 JST)。文案はユーザー承認済みの verbatim、type は "update"。
  { date: "2026-11-21", type: "update", app: "tokei-app", text: "「とけい」の対応状況の表示を、実際の操作に合わせて直しました", verbatim: true},
  // カテゴリー変更 段階1(ねらい・入力のメタデータ是正)の公開(2026-11-21 JST)。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(サイト全体の記載)。
  { date: "2026-11-21", type: "update", text: "「3つの質問」と検索で、教材が見つけやすくなりました", verbatim: true},
  // セキュリティ修正 第3弾の公開(2026-11-20 JST)。文案はユーザー承認済みの verbatim、type は "update"。app は付けない(サイト全体の記載)。
  { date: "2026-11-20", type: "update", text: "サイトの安全性を高める更新を行いました", verbatim: true },
  // RINGO-POTTON-VOICE-PIN-1 の公開(2026-11-20 JST)。文案はユーザー指定の verbatim、type は既存の「追加・改善」= "update"、app はまとめ表示用(この日のりんごポットンは1件のため単独の行)。
  { date: "2026-11-20", type: "update", app: "ringo-potton-app", text: "「りんごポットン」の数え上げの声が、途中で変わらないようになりました", verbatim: true },
  // 更新履歴の記載もれの追記(2026-11-20)。公開時に更新履歴へ載せていなかった4件。文案はすべてユーザー承認済みの verbatim、type は "update"。
  // セキュリティ修正 第2弾の公開(2026-11-20 JST)。
  { date: "2026-11-20", type: "update", text: "SST・マッチング・なぞりんプリント・もぐらたたきで、データの取り込みをより安全にしました", verbatim: true },
  // SRI の追加とセキュリティ修正 第1弾の公開(2026-11-19 JST)。
  { date: "2026-11-19", type: "update", text: "サイトの安全性を高める更新を行いました", verbatim: true },
  // alt 対応バッチ B2 の公開(2026-11-19 JST)。app はまとめ表示用。
  { date: "2026-11-19", type: "update", app: "kyou-no-kiroku", text: "「きょうのきろく」で、選んだ写真が読み上げで分かるようになりました", verbatim: true },
  // alt 対応バッチ B1 の公開(2026-11-18 JST)。
  { date: "2026-11-18", type: "update", text: "いくつかの教材で、選んだ写真が読み上げで分かるようになりました", verbatim: true },
  // L2試作 すごろく写真プレビューの alt の公開(2026-11-15 JST)。文案はユーザー指定の verbatim、type は「追加・改善」= "update"、app はまとめ表示用。
  { date: "2026-11-15", type: "update", app: "sugoroku-app", text: "「すごろく」で、選んだ写真が読み上げで分かるようになりました", verbatim: true },
  // RINGO-POTTON-MOVE-SPEED-1 の公開(2026-11-13 JST)。文案はユーザー指定の verbatim、type は既存の「追加・改善」= "update"、app はまとめ表示用(同日のりんごポットン3件目)。
  { date: "2026-11-13", type: "update", app: "ringo-potton-app", text: "「りんごポットン」に「うごきの はやさ」の設定を追加しました", verbatim: true },
  // RINGO-POTTON-REFUSAL-VOICE-1 (C-2) の公開(2026-11-13 JST)。文案はユーザー指定の verbatim、type は既存の「追加・改善」= "update"、app はまとめ表示用(同日のランダム範囲指定と1件にまとまる)。
  { date: "2026-11-13", type: "update", app: "ringo-potton-app", text: "「りんごポットン」のダミーモードで、おじいさんの声で伝えるようになりました", verbatim: true },
  // RINGO-POTTON-RANDOM-RANGE-1 の公開(2026-11-13 JST)。文案はユーザー指定の verbatim、type は既存の「追加・改善」= "update"、app はまとめ表示用。
  { date: "2026-11-13", type: "update", app: "ringo-potton-app", text: "「りんごポットン」のランダムモードで、数の範囲を選べるようになりました", verbatim: true },
  // RINGO-POTTON-DUMMY-1 (C-1) の公開(2026-11-12 JST)。文案・日付・type はユーザー指定のとおり。
  { date: "2026-11-12", type: "update", app: "ringo-potton-app", text: "「りんごポットン」に「りんごじゃない くだものも まぜる（はってん）」を追加しました" },
  // RINGO-POTTON-SWIPE-1 の公開(2026-11-12 JST)。文案はユーザー指定の verbatim、type は既存の「追加・改善」= "update"。
  { date: "2026-11-12", type: "update", app: "ringo-potton-app", text: "「りんごポットン」に「なでて とる（スワイプ）」を追加しました", verbatim: true },
  // RINGO-POTTON-LEARNING-RECORD-1 の公開(2026-11-12 JST)。文案はユーザー指定の verbatim、type は既存の「追加・改善」= "update"。
  { date: "2026-11-12", type: "update", app: "ringo-potton-app", text: "「りんごポットン」で学習の記録が残せるようになりました", verbatim: true },
  // RINGO-POTTON-FARMER-SIZE-1 の公開(2026-11-12 JST)。文案はユーザー指定の verbatim、type は既存の「改善」= "update"。
  { date: "2026-11-12", type: "update", app: "ringo-potton-app", text: "「りんごポットン」のおじいさんを大きくし、見やすくしました", verbatim: true },
  // TOP-PAGE-NEWS-AND-SNS-LINKS-1(2026-11-11、承認の確定文案)。2件とも type "new"・verbatim。
  { date: "2026-11-11", type: "new", text: "公式SNS（X・Instagram）を開設しました", verbatim: true },
  { date: "2026-11-10", type: "new", text: "「Built with Claude: Japan 2026」に参加し、新作「みんなでかける虹」を制作しました", verbatim: true },
  // Phase D4: トップページ刷新(D3)の公開。type は既存のトップページ改善の記載
  // (2026-07-26・2026-08-08、いずれも "design")に合わせた。verbatim: true により、
  // 同日の「りんごポットン」公開(releaseDate由来の自動entry)とは集約されず、
  // 文面そのままの独立itemとして同日の先頭に表示される。
  { date: "2026-11-08", type: "design", text: "トップページをリニューアルしました", verbatim: true },
  { date: "2026-10-28", type: "update", text: "『はんばいかい レジ』がQRコードに対応しました。", details: [
    "商品ごとにQRコードを作成・印刷できるようになりました。",
    "iPad等のカメラでQRコードを読み取り、商品をカートに追加できます。",
    "商品一覧をURLで共有し、複数の端末で同じ商品一覧を使った販売学習に活用できます。共有URLを読み込む前には、内容を確認する画面が表示されます。",
    "会計の記録は各端末のブラウザ内だけに保存され、複数の端末間で自動的に同期・一元管理されるものではありません。"
  ], verbatim: true },
  { date: "2026-10-17", type: "update", text: "「さわってひろがる」の軌跡記録と画面の読み上げを改善しました。", details: [
    "「操作の軌跡を記録」の初期設定を改善し、以前の学習記録がある端末でも、設定をまだ保存していない場合はONになるようにしました。",
    "明示的に保存したON・OFFの設定は、そのまま引き継がれます。",
    "記録画面や設定画面などの見出し構造を改善し、VoiceOverなどの読み上げ機能で画面を把握しやすくしました。",
    "これまでの学習記録は、引き続き確認できます。"
  ], verbatim: true },
  { date: "2026-10-11", type: "update", text: "複数の教材で、アクセシビリティ設定画面の使いやすさを改善しました。", details: [
    "設定画面を開いている間、Tabキーなどで操作しても画面の外に出てしまわないようにしました。",
    "一部の教材で、設定画面を使っている途中で選んでいる場所（フォーカス）がわからなくなる問題を改善しました。",
    "一部の教材で、アクセシビリティ設定とアプリ内の別の画面を切り替えるときの操作を改善しました。",
    "「じゃんけん まなぼう！」の「つかいかた」画面の操作を改善しました。"
  ], verbatim: true },
  { date: "2026-10-05", type: "update", text: "教材紹介ページと検索の使いやすさを改善しました。", details: [
    "一部の教材の紹介文を、内容がよりわかりやすくなるよう見直しました。",
    "一部の教材の紹介ページに、「あわせて使える教材」として関連する教材へのご案内を追加しました。",
    "教材紹介ページの検索で、一致する教材が見つからなかったときの表示を改善しました。"
  ], verbatim: true },
  { date: "2026-10-03", type: "update", text: "「さわってひろがる」の軌跡記録の初期設定と、設定保存時のお知らせを改善しました。", details: [
    "2026年10月3日から、新しく使い始める端末では「操作の軌跡を記録」の初期設定がONになりました。",
    "すでにお使いの端末の設定は変更されません。これまでの設定のままお使いいただけます。",
    "設定の保存がうまくいかなかったときに、画面にわかりやすいお知らせが表示されるようになりました。"
  ], verbatim: true },
  { date: "2026-10-02", type: "update", text: "SSTの振り返りと学習の記録への導線を更新しました。", details: [
    "「4週間のふりかえり」で、今週を含む月曜起点の4週間の活動をまとめて確認できます。",
    "「選択の履歴」で、同じ場面・設問で選んだ回答を、選択グリッド・選択肢の全文・個別の履歴で振り返れます。",
    "SSTのホーム画面から「4週間のふりかえり」「選択の履歴」を直接開けるようになりました。共通の「学習の記録」でも、タイムラインの各SSTの記録からそれぞれの画面に進めます。",
    "SSTアプリの紹介ページと「つかいかた」にも、これらの機能についての説明を追加しました。",
    "記録はこのブラウザに保存されたものを表示します。生徒別の記録や長期保存を新たに行うものではありません。選んだ回答から能力・成長・支援の効果を自動で判定する機能ではありません。"
  ], verbatim: true },
  { date: "2026-09-28", type: "new", text: "「入力・操作サポートガイド」を新しく公開しました。", details: [
    "タッチ・外部スイッチ・視線入力など、お子さんに合った操作方法の選び方をまとめたページです。",
    "Blue2などの外部スイッチ、Tobii Eye Tracker 5などの視線入力機器との組み合わせ方をご紹介しています。",
    "誤操作を防ぐための端末設定についてもご案内しています。",
    "印刷・PDF保存にも対応しており、必要な部分だけ紙でもご確認いただけます。",
    "「スイッチ・視線入力をお使いの方へ」バナーと見分けやすいよう、色を変えています。",
    "トップページ・教材紹介ページのバナーからご案内しています。"
  ], verbatim: true },
  { date: "2026-09-28", type: "update", text: "「3つの質問でピッタリのアプリを探す」の精度を高めました。", details: [
    "質問1「操作方法」を、タッチ・外部スイッチ・視線入力・こだわらない、の4つから選べるようにしました。",
    "実際にスイッチ・視線入力に対応しているアプリを、これまでより漏れなくご紹介できるようにしました。",
    "質問3で選んだ内容(ことば・時間・気持ち・生活など)が、おすすめの並び順にも反映されるようにしました。",
    "「スイッチ・視線入力をお使いの方へ」ページのご紹介アプリも増やしました。"
  ], verbatim: true },
  { date: "2026-09-27", type: "update", text: "SST『今週のできたことレポート』をPDFとして保存できるようになりました。", details: [
    "「🖨️ PDFで保存する」ボタンから、iPadやパソコンの標準の印刷機能を使ってPDFに保存できます。",
    "折りたたんでいる詳しい記録も、PDFではすべて開いた状態で印刷されます。",
    "対象期間・お名前欄（任意）・コメント欄の内容も、そのままPDFに反映されます。",
    "外部のサービスやクラウドへは送信されず、お使いの端末内だけで保存できます。"
  ], verbatim: true },
  { date: "2026-09-22", type: "update", text: "「カタカナ まなぼう！」と「マッチング」のスイッチ操作を改善しました。", details: [
    "スイッチスキャン中にスペースキーやEnterキーを1回押すと、選んでいる項目だけが1回反応するようにしました。",
    "スイッチを長く押したときに、同じ項目が繰り返し反応しないようにしました。",
    "「マッチング」のアクセシビリティ設定画面を、スイッチスキャンで選べるようにしました。",
    "「マッチング」の詳しい設定画面で、現在選んでいる項目を黄色い枠で確認できるようにしました。"
  ], verbatim: true },
  { date: "2026-09-19", type: "update", text: "学習の記録で、画像や軌跡を含む完全バックアップを書き出せるようにしました。", details: [
    "「なぞり書き」「ひらがな」「カタカナ」「さわってひろがる」の記録詳細から、完全バックアップ（JSON形式）を保存できます。",
    "なぞった画像や、なぞりの線の軌跡など、CSVには含まれない情報もそのまま保存されます。",
    "これまでのCSV保存は、今までどおりお使いいただけます。",
    "バックアップの書き出しでは、端末内の記録は変更されません。",
    "ファイル名に、お子さまのお名前などは含まれません。"
  ], verbatim: true },
  // 同日3件目(下の2件に続く)。CHANGELOG-DATE-SAME-DAY-ENTRY-1で対応済みのため、
  // 同日に何件あっても個別entryのまま正常表示される。
  { date: "2026-09-18", type: "update", text: "学習の記録の保存を、より安心してお使いいただけるようにしました。", details: [
    "端末の空き容量が少ない場合など、記録の保存がうまくいかなかったときに、画面にわかりやすいお知らせが表示されるようになりました。",
    "保存がうまくいかなかった場合でも、それまでに保存されていた記録が消えることはありません。",
    "お知らせは画面表示だけでなく、読み上げ機能でも確認できます。",
    "一時的な問題が解消すれば、そのまま記録を続けてお使いいただけます。"
  ], verbatim: true },
  // 同日2件目(ひらがな・カタカナに続く)。CHANGELOG-DATE-SAME-DAY-ENTRY-1で
  // 対応済みのため、同日に何件あっても個別entryのまま正常表示される。
  { date: "2026-09-18", type: "update", text: "「おかね」「とけい」「しりとり」の学習記録を見やすくしました。", details: [
    "共通の「学習の記録」から、取り組んだ内容の主な詳しい情報を確認できるようになりました。",
    "「とけい」は、取り組んだ問題の形式（よむもんだい・みつけるもんだい・まぜまぜ）を正しく表示します。",
    "「しりとり」は、取り組んだ問題数のモードを正しく表示します。",
    "共通の「学習の記録」から、詳しい記録をCSV形式で保存できます。"
  ], verbatim: true },
  { date: "2026-09-18", type: "update", text: "ひらがな・カタカナの学習記録で、なぞった線を確認できるようになりました。", details: [
    "保存されたなぞりの線を「学習の記録」から確認できます。",
    "1画だけでなく、複数の画もそれぞれ確認できます。",
    "対象文字やストローク数などの情報も確認できます。",
    "アプリ内と共通「学習の記録」で同じ記録を確認できます。",
    "詳しい記録をCSV形式で保存できます。"
  ], verbatim: true },
  { date: "2026-09-17", type: "update", text: "SSTの学習記録を『学習の記録』から詳しく確認できるようになりました。", details: [
    "ロールプレイやことばクイズなど、SSTの詳しい記録を共通の「学習の記録」画面からも確認できるようになりました。",
    "場面・問題文・提示された選択肢・選んだ回答・教材内区分などを表示します。",
    "SSTの詳しい記録をCSV形式で保存できるようになりました。",
    "アプリ内の記録と共通の「学習の記録」で、同じ内容を確認できます。",
    "「学習の記録」やホーム画面への移動をより確実にしました。"
  ], verbatim: true },
  // CHANGELOG-DATE-SAME-DAY-ENTRY-1: SSTと同じ2026-09-17。以前は同日2件目の
  // verbatim entryをgenerateChangelog()が正しく扱えず(1calendar date=1item前提)、
  // 未来日付の09-18へ回避的にずらしていた。generateChangelog()側の修正(verbatim
  // entryは同日に何件あっても個別itemのまま返す)により、正しい実施日へ戻す。
  { date: "2026-09-17", type: "update", text: "「ほうこうとばしょをまなぼう」の学習記録を詳しく確認できるようになりました。", details: [
    "問題の内容を確認できるようになりました。",
    "子どもが選んだ回答を確認できます。",
    "正解の内容を確認できます。",
    "結果を確認できます。",
    "アプリ内の記録と共通の「学習の記録」で、同じ内容を確認できます。",
    "詳しい記録をCSV形式で保存できます。"
  ], verbatim: true },
  // 同日3件目(SST・directions-appに続く)。CHANGELOG-DATE-SAME-DAY-ENTRY-1で
  // 対応済みのため、同日に何件あっても個別entryのまま正常表示される。
  { date: "2026-09-17", type: "update", text: "「おおきい？ちいさい？くらべよう」「かたちをあわせよう」の学習記録を詳しく確認できるようになりました。", details: [
    "「おおきい？ちいさい？くらべよう」の詳しい学習記録を確認できます。",
    "「かたちをあわせよう」の詳しい学習記録を確認できます。",
    "問題内容や選んだ内容、正解・間違い、反応時間などを確認できます。",
    "「かたちをあわせよう」は、形・大きさ・パズルごとの記録を確認できます。",
    "アプリ内の記録と共通の「学習の記録」で、同じ内容を確認できます。",
    "詳しい記録をCSV形式で保存できます。"
  ], verbatim: true },
  // 同日4件目(SST・directions-app・kurabeyou/katachiに続く)。同じくCHANGELOG-
  // DATE-SAME-DAY-ENTRY-1で対応済みのため、同日に何件あっても個別entryのまま
  // 正常表示される。
  { date: "2026-09-17", type: "update", text: "「なぞり書き練習ツール」の学習記録で、なぞった画像を確認できるようになりました。", details: [
    "保存されたなぞり書きの画像を、共通の「学習の記録」画面からも確認できるようになりました。",
    "1文字ずつ取り組んだ場合は、文字ごとの画像をまとめて確認できます。",
    "続けて書くモードで取り組んだ場合の画像も確認できます。",
    "画像とあわせて、取り組んだ文字数などの情報も確認できます。",
    "アプリ内の記録と共通の「学習の記録」で、同じ内容を確認できます。",
    "詳しい記録をCSV形式で保存できます。"
  ], verbatim: true },
  { date: "2026-09-16", type: "update", text: "「さわってひろがる」の学習記録を詳しく確認できるようになりました。", details: [
    "タップした回数・スワイプした回数など、操作の内容を詳しく記録できるようになりました。",
    "「せんせい用せってい」で「操作の軌跡を記録」をONにすると、画面のどこを触ったかの軌跡をあとから確認できます（視線を使った反応の位置は記録しません。初期設定についての最新の条件は、2026年10月17日の更新履歴をご確認ください）。",
    "アプリ内の「きろくをみる」だけでなく、共通の「学習の記録」画面からも同じ内容を確認できるようになりました。",
    "きろくの記録・軌跡の記録は、それぞれCSV形式で保存できます。"
  ], verbatim: true },
  { date: "2026-09-13", type: "update", text: "SSTの学習記録機能を強化しました。", details: [
    "SSTで取り組んだ場面や問題文、提示された選択肢、選んだ回答などを、これまでより詳しく記録できるようになりました。",
    "記録画面で学習の様子を振り返れるほか、CSV形式での保存にも対応しています。"
  ], verbatim: true },
  { date: "2026-09-06", type: "update", text: "一部の教材の使いやすさと、『すごろく』のマスの内容を改善しました。", details: [
    "一部の教材で、キーボード操作や設定まわりの使いやすさを改善しました。",
    "一部の教材で、スイッチ操作や全画面表示ボタンの使いやすさを改善しました。",
    "『すごろく』のマスの内容や表示を改善しました。"
  ], verbatim: true },
  { date: "2026-09-05", type: "new", text: "対応している教材から『学習のきろく』を開きやすくしました。" },
  { date: "2026-09-05", type: "new", text: "『オフラインで使うには』ページへの導線を分かりやすくしました。" },
  { date: "2026-09-05", type: "new", text: "オフラインで使う方法を分かりやすくご案内するページを追加しました。" },
  { date: "2026-09-05", type: "new", text: "特別支援教育やICT活用に関する『関連サイト』ページを追加しました。" },
  { date: "2026-09-05", type: "new", text: "『学習のきろく』『じゃんけん』『とけい』を、ホーム画面からオフラインでも使えるようにしました。" },
  { date: "2026-09-02", type: "new", text: "先生・支援者向けの『学習のきろく』を公開しました。複数の教材に保存された学習記録を、1つの画面でまとめて振り返れます。" },
  { date: "2026-09-01", type: "update", text: "2つの教材に学習記録機能を追加しました。", details: [
    "『じゃんけん まなぼう！』に学習記録機能を追加し、間違えた内容を振り返れるようにしました。",
    "『はんばいかい レジ』に学習記録機能を追加し、購入した商品の内訳を振り返れるようにしました。",
  ], verbatim: true },
  { date: "2026-08-31", type: "update", text: "学習記録機能の改善と、新しいパズル遊びの追加をしました。", details: [
    "「もぐらたたき」で、ホーム画面から学習記録を確認できるようにしました。",
    "「とけい」で、クイズの学習記録を保存して、あとから確認できるようにしました。",
    "「とけい」の学習記録のCSV書き出しを、見やすい形式に改善しました。",
    "「かたちをあわせよう」に、色や形を組み合わせて絵を完成させる新しい遊び方「かたちでつくろう」を追加しました。20種類のパズルを、タッチ・視線入力・スイッチなど、いろいろな操作方法で楽しめます。",
    "学習記録の保存処理を改善しました。",
    "「視線キーボード」のWord保存を改善しました。Wordファイルが重複して保存される問題を修正し、DOCX形式で保存できるようにしました。",
    "「なぞり書き練習ツール」の学習記録機能を改善しました。「ぼうさいたんけんたい」では、記録を端末に保存して、あとから振り返れるようにしました。",
    "「マッチング」と「しりとりあそび」に学習記録機能を追加しました。あそび終わるたびに記録が端末に保存され、あとから振り返ったり、CSVで書き出したりできます。",
  ], verbatim: true },
  { date: "2026-08-30", type: "update", text: "教材の使いやすさと学習記録、視線キーボードの機能を改善しました。", details: [
    "『ひらがな まなぼう！』『カタカナ まなぼう！』で、なぞり判定を『やさしく・ひょうじゅん・ていねいに』の3段階から選べるようにし、実際に書いた文字を学習記録から見返せるようにしました。あわせて、複数の教材で学習記録やCSV出力を改善しました。",
    "『視線キーボード』で、複数のユーザーを切り替えて使うときに、それぞれの入力履歴や使用状況の記録がきちんと分けて保存・削除されるようにしました。また、履歴や使用状況の画面のボタンを押しやすく、操作しやすく改善しました。",
    "『なぞり書き練習ツール』『なぞりんプリント』で、ひらがなの字体を『標準』『やさしい丸文字』『手書きふう』の3種類から選べるようにしました。あわせて、『なぞり書き練習ツール』の活動記録を、保存・削除できるように改善しました。",
    "『なぞり書き練習ツール』の活動記録CSVを、日付・時刻・練習した文字・進み具合・活動時間が分かりやすい形式に改善しました。",
    "『とけい』『ぼうさいたんけんたい』『じゃんけん まなぼう！』など11の教材に「つかいかた」を追加・改善し、はじめて使う先生や支援者の方にも、教材の目的や操作方法がすぐに分かるようにしました。",
  ], verbatim: true },
  { date: "2026-08-25", type: "update", text: "いくつかの教材のなぞり判定を改善しました。", details: [
    "「ひらがな まなぼう！」のなぞり判定を改善しました。",
    "「カタカナ まなぼう！」のなぞり判定を改善しました。",
  ] },
  { date: "2026-08-25", type: "update", text: "プライバシーに関するご案内を分かりやすくしました。" },
  { date: "2026-08-19", type: "update", text: "「コミュニケーションボード」の視線入力設定を充実しました。" },
  { date: "2026-08-19", type: "update", text: "「かたちをあわせよう」の視線入力設定を充実しました。" },
  { date: "2026-08-19", type: "update", text: "「おおきい？ちいさい？くらべよう」の視線入力設定を充実しました。" },
  { date: "2026-08-19", type: "update", text: "「じゅんばんにみよう」の設定画面を閉じたあとの操作をより分かりやすくしました。" },
  { date: "2026-08-19", type: "update", text: "「じゅんばんにみよう」の設定ボタンを操作しやすくしました。" },
  { date: "2026-08-19", type: "update", text: "「じゅんばんにみよう」の視線入力の設定を充実させました。" },
  { date: "2026-08-19", type: "update", text: "「どこかな？みーつけた！」の視線入力の設定を充実させました。" },
  { date: "2026-08-19", type: "update", text: "「みるとひろがる」の視線入力の設定を充実させました。" },
  { date: "2026-08-15", type: "update", text: "「みるとひろがる」の効果音と表示を改善しました。" },
  { date: "2026-08-14", type: "design", text: "アプリのデザインを、より楽しく親しみやすく改善しました。", details: [
    "「みるとひろがる」は、6種類のかわいいおもちゃが登場する「おもちゃのへや」に生まれ変わりました。働きかけると、おもちゃが動いたり音が鳴ったりして応えてくれます。",
    "「けずりえ」の下絵イラストを、より親しみやすく改善しました。",
  ] },
  { date: "2026-08-13", type: "update", text: "各アプリの不具合をまとめて修正しました。", details: [
    "「かたちをあわせよう」に大きさを見分ける学習を追加し、図形の見やすさや操作性も改善しました",
  ] },
  { date: "2026-08-12", type: "update", text: "各アプリの不具合をまとめて修正しました。", details: [
    "「なぞり書き練習ツール」で、スイッチ操作中にスペースキーやEnterキーでボタンを選べない問題を修正しました。",
    "「視線入力キーボード」で、よく使うフレーズやAACカード、予測変換の候補を選んでも、入力欄に反映されないことがある問題を修正しました。",
    "「ひらがな まなぼう！」で、スイッチ操作のときに1回の操作で複数回反応してしまうことがある問題（マッチングで選んでもすぐ選択が消えてしまうなど）と、スイッチ操作を終了した直後に、選択位置が意図せず動いてしまうことがある問題を修正しました。",
    "「すうじ まなぼう！」で、スイッチ操作のときに1回の操作で複数回反応してしまうことがある問題（マッチングで選んでもすぐ選択が消えてしまうなど）と、スイッチ操作を終了した直後に、選択位置が意図せず動いてしまうことがある問題を修正しました。",
    "「おおきい？ちいさい？くらべよう」に「ながい・みじかい」の学習や、大きさ・長さの順に3つ並べる学習を追加し、問題数の選択や学習記録の確認・CSV書き出しができるようにしました。また、画面の見やすさや操作性も改善しました。",
    "「かたちをあわせよう」の図形の見やすさ、操作性を改善しました",
  ] },
  { date: "2026-08-11", type: "update", text: "各アプリの不具合をまとめて修正しました。", details: [
    "「すごろく」スイッチ操作でスキャンをオフにした直後に、選んだボタンのハイライトが消えずに残ってしまうことがある問題を修正しました。",
    "「おんがくあそび」スイッチ操作でスキャン中に、アクセシビリティ設定などの共通ボタンを選んで決定すると操作できなくなる問題を修正しました。",
  ] },
  { date: "2026-08-08", type: "design", text: "トップページや教材紹介ページを、さらに使いやすく改善しました。", details: [
    "トップページで、目的や操作方法（スイッチ・タッチなど）からも教材を探しやすくしました。",
    "教材紹介ページで、キーボード操作がしやすくなるよう見直しました。",
    "ボタンやリンクを押しやすい大きさに整え、操作の安心感を高めました。",
  ] },
  { date: "2026-08-07", type: "update", text: "アクセシビリティと操作性を大幅に改善しました。", details: [
    "文字サイズ設定を見直し、各アプリで統一した表示になるよう改善しました。",
    "キーボードやスイッチなど、さまざまな操作方法で利用しやすいよう改善しました。",
    "文字を大きくした際の表示やレイアウトを見直し、小さな画面でも使いやすくしました。",
    "ボタンや画面の操作性を改善し、より安心して利用できるよう調整しました。",
    "各アプリのアクセシビリティを見直し、どのまな全体の使いやすさを向上させました。",
  ] },
  { date: "2026-08-01", type: "update", text: "サイト全体の品質向上に関するお知らせを掲載しました。" },
  { date: "2026-07-26", type: "design", text: "トップページをより使いやすく改善しました。", details: [
    "アプリを探しやすいよう、検索やおすすめアプリの配置を見直しました。",
    "初めて利用する方が目的のアプリへ素早くアクセスできるよう改善しました。",
    "情報を整理し、「どのまならしい」落ち着いたデザインへ調整しました。",
  ] },
  { date: "2026-07-26", type: "update", text: "アクセシビリティを改善しました。", details: [
    "スクリーンリーダーや検索エンジンがページを理解しやすい構成へ改善しました。",
    "ページ構造を整理し、より利用しやすくなりました。",
  ] },
  { date: "2026-07-19", type: "update", text: "各アプリを更新しました。", details: [
    "「とけい」に「とけいタイマー」機能を追加：時間・分・秒を設定すると、アナログ時計の時針・分針・秒針が実際の時計と同じ速さで動きながらカウントダウンします。知的障害のある児童生徒にも分かりやすいよう、針を色・太さ・長さではっきり区別しています。",
    "「しりとりあそび」の単語データを一部見直し：しりとりがつながりにくかった単語を、より遊びやすい単語に入れ替えました。",
    "「けずりえ」のバグを修正：何も削っていないのに、開いた瞬間に「やったね！」の完成画面が表示されてしまう不具合を修正しました。",
    "「とけい」の「とけいタイマー」タブが白背景に白文字で読めなくなっていた不具合を修正しました。",
    "「とけい」の「とけいタイマー」で、時間になった後「もどす」ボタンを押さなくても続けて次の時間を設定できるようにしました。",
    "「なぞりんプリント」の「どのまな」2次元コードの表示・非表示ボタンを廃止し、印刷するプリントには常に2次元コードとURLが入るようにしました。",
  ] },
  { date: "2026-07-12", type: "update", text: "各アプリの不具合をまとめて修正しました。", details: [
    "「カタカナ まなぼう！」マッチングときろくのボタンの間に不自然な空白ができていた問題を修正",
    "「すうじ まなぼう！」マッチングで数字の横にイラストを表示できるようにしました（表示のON/OFFも選べます）",
    "「なぞり書き練習ツール」練習スタイル等の選択欄で文字が見切れる問題を修正",
    "「なぞり書き練習ツール」続けて書くモードで、スライダーを動かしても途中から画面が動かなくなる問題を修正",
    "「なぞり書き練習ツール」「全部けす」の近くに触れただけで消えてしまう問題を修正（2回押して確定する方式に変更）",
    "「しりとりあそび」トップ画面の上に不要な白い帯が表示される問題を修正",
    "「読み書きサポートエディタ」ふりがなが一部の漢字にしか振られない問題を修正（常用漢字に対応）",
    "「ぼうさいたんけんたい」回答後の解説を、項目ごとに読み上げられるようにしました",
    "「マッチング」スイッチスキャンが動作しない問題と、パソコンでスクロールできない問題を修正",
    "「きょうのきろく」ボタンが重なって気持ちを選べない問題を修正",
    "「ひかるボタン」「おえかきひろば」設定から詳細設定が開けない問題を修正",
    "「SST」声の種類を変えても反映されない問題を修正",
    "「コミュニケーションボード」ボタンを押しても何も表示されない問題を修正",
    "「けずりえ」全画面の切り替えで削った内容が消える問題を修正（完成の基準も1%単位で調整できるようにしました）",
    "「もぐらたたき」画面ロックの解除に暗証番号を不要にしました",
    "「おんがくあそび」鍵盤を押すと音名の色付き丸が浮き出るようにしました",
  ] },
  { date: "2026-07-11", type: "update", text: "サイト名を「どのまな」に変更し、ロゴやデザインを一新しました。" },
  { date: "2026-07-05", type: "update", text: "「おんがくあそび」のバグを修正しました。" },
  { date: "2026-07-05", type: "update", text: "「ひかるボタン」のバグを修正しました。" },
  { date: "2026-07-05", type: "update", text: "「すごろく」にオンラインモードを追加しました。" },
  { date: "2026-06-21", type: "update", text: "「おかねのべんきょう」を修正しました。" },
  { date: "2026-06-21", type: "update", text: "「すごろく」を修正しました。" },
  { date: "2026-06-21", type: "update", text: "「SST ソーシャルスキルトレーニング」の内容（分岐ストーリー、きもち日記）を更新しました。" },
  { date: "2026-06-21", type: "update", text: "「コミュニケーションボード」のバグを修正しました。" },
  { date: "2026-06-17", type: "update", text: "「SST ソーシャルスキルトレーニング」の内容を更新しました。" },
  { date: "2026-06-13", type: "update", text: "「ひかるボタン」のバグを修正しました。" },
  { date: "2026-06-11", type: "update", text: "「SST ソーシャルスキルトレーニング」の内容を大幅に修正しました。" },
  { date: "2026-06-09", type: "update", text: "「すごろく」を修正しました。" },
  { date: "2026-06-09", type: "update", text: "「けずりえ」のバグを修正しました。" },
   { date: "2026-06-07", type: "update", text: "「SST ソーシャルスキルトレーニング」の内容を修正しました。" },
  { date: "2026-06-07", type: "update", text: "「しりとり」のバグを修正しました。" },
  { date: "2026-05-31", type: "update", text: "「なぞり書き練習ツール」にワークシートを印刷できる機能を追加しました。" },
   // ここに「アプリ追加以外」の更新履歴を書く(機能追加・改修・お知らせなど)
  // 例: { date: "2026-04-20", type: "update", text: "ホーム画面を更新しました" },
  { date: "2026-04-20", type: "new",  text: "ホーム画面を更新しました" },
  { date: "2026-03-13", type: "new",  text: "ホームページを開設しました" },
];

function formatDateJP(ymd) {
  // "2026-04-22" → "2026年4月22日"
  const [y, m, d] = ymd.split('-').map(s => parseInt(s, 10));
  return `${y}年${m}月${d}日`;
}

// Phase26-D4: MANUAL_CHANGELOG の各行は歴史的に「「アプリ名」で...」という表記が
// 大半だが、そのアプリ名は必ずしも現行 apps-data.json の title と一致しない
// (改名・表記ゆれ: 例「読み書きサポートエディタ」→現行「よみかき サポートエディタ」、
// 「ひかるボタン」→現行「ひかるボタン（注視訓練）」、「おかねのべんきょう」→現行
// 「おかねのおべんきょう」等)。誤った統合を避けるため、曖昧な正規表現一致では
// なく、実際の過去データを確認して構築したこの明示的なエイリアス表のみを
// 「安全にアプリだと判断できる」根拠として使う。ここに無い表記は非アプリ扱いにする。
const APP_NAME_ALIASES = {
  'なぞり書き練習ツール': 'nazori-app',
  '視線入力キーボード': 'gaze-keyboard',
  '視線キーボード': 'gaze-keyboard',
  'ひらがな まなぼう！': 'hiragana-learn',
  'すうじ まなぼう！': 'suji-manabou',
  'おおきい？ちいさい？くらべよう': 'kurabeyou-app',
  'かたちをあわせよう': 'katachi-awase-app',
  'すごろく': 'sugoroku-app',
  'おんがくあそび': 'ongaku-app',
  'とけい': 'tokei-app',
  'しりとりあそび': 'shiritori2',
  'しりとり': 'shiritori2',
  'けずりえ': 'scratch-app',
  'なぞりんプリント': 'nazorin-print',
  'カタカナ まなぼう！': 'katakana-app',
  '読み書きサポートエディタ': 'yomikaki-app',
  'よみかき サポートエディタ': 'yomikaki-app',
  'ぼうさいたんけんたい': 'bosai-app',
  'マッチング': 'matching-app',
  'きょうのきろく': 'kyou-no-kiroku',
  'ひかるボタン': 'tyushi',
  'ひかるボタン（注視訓練）': 'tyushi',
  'おえかきひろば': 'drawing-app',
  'SST': 'sst-app',
  'SST ソーシャルスキルトレーニング': 'sst-app',
  'コミュニケーションボード': 'kimochi-board',
  'もぐらたたき': 'mogura-tataki',
  'おかねのべんきょう': 'okane-app',
  'おかねのおべんきょう': 'okane-app',
};

// 文字列先頭から連続する「...」を全て取り出す。先頭以外(文中)の「」は対象外とする
// ことで、「とけい」の「とけいタイマー」タブが... のような「アプリ名の中の機能名」
// を誤ってアプリ名として拾わない。「ひかるボタン」「おえかきひろば」設定から... の
// ような、1行で2アプリに触れているケースは両方とも正しく拾える。
function extractLeadingAppNames(text) {
  const names = [];
  let rest = String(text);
  let m;
  while ((m = rest.match(/^「([^」]+)」/))) {
    names.push(m[1]);
    rest = rest.slice(m[0].length);
  }
  return names;
}

function generateChangelog(apps) {
  const appById = {};
  apps.forEach(a => { appById[a.id] = a; });

  // CHANGELOG-SAME-DAY-APP-GROUP-1: `app` は明示フィールドのみを根拠にする（「」抽出は
  // しない。既存データには先頭の「」がアプリでない記録・『』表記・機能名の「」が混在するため）。
  // 書き間違いを黙って別アプリ扱いにしないよう、未知の id は生成を止める。
  MANUAL_CHANGELOG.forEach(e => {
    if (e.app === undefined) return;
    if (typeof e.app !== 'string' || !appById[e.app]) {
      throw new Error(`更新履歴の app が apps-data.json に存在しません: ${JSON.stringify(e.app)} (${e.date} ${e.text})`);
    }
  });

  // アプリの releaseDate から自動生成。sourceAppId を持たせ、後続の集約処理が
  // 曖昧な文字列一致に頼らず確実にアプリを特定できるようにする。
  // 同じ教材(app スラッグ一致)で日付が releaseDate と一致する手動エントリが MANUAL_CHANGELOG にある場合は、
  // その教材の自動エントリ(「○○を公開しました」)を作らない(同日に同じ公開が2件並ぶのを避ける。手動側が正)。
  const hasManualReleaseEntry = a => MANUAL_CHANGELOG.some(e => e.app === a.id && e.date === a.releaseDate);
  const autoEntries = apps
    .filter(a => a.releaseDate && !hasManualReleaseEntry(a))
    .map(a => ({
      date: a.releaseDate,
      type: 'new',
      text: `「${a.releaseDisplayName || a.title}」を公開しました`,
      sourceAppId: a.id,
      ...(a.releaseDetails ? { details: a.releaseDetails } : {})
    }));

  // 手動エントリーと結合し、日付の新しい順にソート
  const all = [...autoEntries, ...MANUAL_CHANGELOG];
  all.sort((a, b) => b.date.localeCompare(a.date));

  // 1 calendar date = 1 visible changelog entry（Phase26-D2）は維持したまま、
  // Phase26-D4ではさらに 1 app = 1 visible detail item / 1 意味のあるsite変更 = 1 item
  // まで集約する。元のMANUAL_CHANGELOG/releaseDetailsは一切書き換えず、ここでは
  // 表示用の集約だけを行う。
  const dateOrder = [];
  const dateGroups = {};
  all.forEach(item => {
    if (!dateGroups[item.date]) {
      dateGroups[item.date] = [];
      dateOrder.push(item.date);
    }
    dateGroups[item.date].push(item);
  });

  const TYPE_PRIORITY = ['new', 'update', 'design', 'fix'];

  // CHANGELOG-DATE-SAME-DAY-ENTRY-1: 1 calendar date = 1 visible changelog "item"という
  // 旧Phase26-D2の前提を緩和する。renderChangelog()/changelogItemHTML()(index.html)は
  // 元々1つの<ul>へ任意個のitemを描画できる汎用実装であり(月単位でグループ化するだけで、
  // 1日=1itemという制約はDOM/CSS側には無い)、この制約は本関数(generateChangelog)側にのみ
  // 存在していた。`verbatim: true`の手動entryは、他のentryと同日であっても実プロダクト
  // 意味・見出し・detailsを一切混ぜてはならない独立した内容のため、同日に何件あっても
  // 各々を個別のitemとして返す(1件のときの既存出力と完全に同じ形——単一entry日の後方
  // 互換性はここで保たれる)。verbatimでないentry(自動release/手動update文言の混在)は、
  // 引き続き既存のアプリ名寄せ集約ロジックで1つのitemへまとめる(複数entry日の既存挙動を
  // 完全維持)。
  // CHANGELOG-SAME-DAY-APP-GROUP-1: 同じ日付・同じ `app` の手動記録が2件以上ある場合だけ、
  // 1項目「「<title>」を更新しました」にまとめる。各記録の原文・種別・details は entries に
  // そのまま保持し（文は書き換えない）、件数は所属記録の updateCount の合計（月の件数は不変）。
  // バッジは所属記録の最優先種別。まとめた項目はその日の先頭に置く。まとめに入らなかった記録
  // （app なし、その日にその app が1件だけ、自動の「公開しました」= sourceAppId 側）は、
  // 下の既存処理をそのまま通るので表示は従来と同じ。
  function splitSameDayAppGroups(date, members) {
    const counts = {};
    members.forEach(m => { if (m.app) counts[m.app] = (counts[m.app] || 0) + 1; });
    const order = [];
    const byApp = {};
    const rest = [];
    members.forEach(m => {
      if (m.app && counts[m.app] >= 2) {
        if (!byApp[m.app]) { byApp[m.app] = []; order.push(m.app); }
        byApp[m.app].push(m);
      } else {
        rest.push(m);
      }
    });
    const groupItems = order.map(appId => {
      const entries = byApp[appId].map(m => {
        const details = Array.isArray(m.details) ? m.details.map(d => String(d).trim()).filter(Boolean) : [];
        return details.length > 0
          ? { type: m.type, text: m.text, details, updateCount: details.length }
          : { type: m.type, text: m.text, updateCount: 1 };
      });
      const types = entries.map(e => e.type);
      return {
        date,
        type: TYPE_PRIORITY.find(t => types.includes(t)) || types[0],
        text: `「${appById[appId].title}」を更新しました`,
        entries,
        updateCount: entries.reduce((sum, e) => sum + e.updateCount, 0)
      };
    });
    return { groupItems, rest };
  }

  return dateOrder.flatMap(date => {
    const { groupItems, rest: members } = splitSameDayAppGroups(date, dateGroups[date]);
    const verbatimMembers = members.filter(m => m.verbatim);
    const nonVerbatimMembers = members.filter(m => !m.verbatim);

    const verbatimItems = verbatimMembers.map(m => {
      const details = Array.isArray(m.details) ? m.details.map(d => String(d).trim()).filter(Boolean) : [];
      return details.length > 0
        ? { date, type: m.type, text: m.text, details, updateCount: details.length }
        : { date, type: m.type, text: m.text, updateCount: 1 };
    });

    if (nonVerbatimMembers.length === 0) {
      return [...groupItems, ...verbatimItems];
    }

    const appGroups = {}; // appId -> { releasedHere, updatedHere, updateType, updateLines }
    const appOrder = [];
    const siteItems = []; // { text } — アプリを安全に特定できない/アプリ横断の変更

    nonVerbatimMembers.forEach(m => {
      if (m.sourceAppId) {
        // automatic release entry: アプリは確定済み
        if (!appGroups[m.sourceAppId]) {
          appGroups[m.sourceAppId] = { releasedHere: false, updatedHere: false, updateType: m.type, updateLines: [] };
          appOrder.push(m.sourceAppId);
        }
        appGroups[m.sourceAppId].releasedHere = true;
        return;
      }

      const contentLines = (Array.isArray(m.details) && m.details.length > 0) ? m.details : [m.text];
      const perLineApps = [];
      let allLinesMatched = true;
      contentLines.forEach(line => {
        const names = extractLeadingAppNames(line).map(n => APP_NAME_ALIASES[n]).filter(Boolean);
        if (names.length === 0) allLinesMatched = false;
        perLineApps.push(names);
      });

      if (!allLinesMatched) {
        // 1行でもアプリを安全に特定できない場合、このentry全体を1つのsite項目として
        // 扱う（誤ったアプリへの統合より、元のtextをそのまま見せる方が安全）。
        siteItems.push({ text: m.text });
        return;
      }
      // 各行が指すアプリを判定するのと同時に、その行の原文(MANUAL_CHANGELOGの著者が
      // 書いたuser-facing text)自体もappごとに保持する(Phase26-F)。この原文は、
      // 後段でその日のそのアプリの改善内容として一意に確定できる場合(＝同日にその
      // アプリを指す行が1本だけの場合)にそのまま表示へ使う。Structure(1 app=1 item
      // への集約)は自動化してよいが、著者が書いたsemantics(具体的に何が良くなったか)
      // は生成処理が勝手に一般化・破棄してはならない、というPhase26-E策定の原則
      // (Structure may be normalized; semantics must be preserved)をここで実装する。
      contentLines.forEach((line, idx) => {
        perLineApps[idx].forEach(appId => {
          if (!appGroups[appId]) {
            appGroups[appId] = { releasedHere: false, updatedHere: false, updateType: m.type, updateLines: [] };
            appOrder.push(appId);
          }
          appGroups[appId].updatedHere = true;
          appGroups[appId].updateType = m.type;
          appGroups[appId].updateLines.push(String(line).trim());
        });
      });
    });

    const releaseApps = [];
    const updatedOnlyApps = [];
    const detailLines = [];
    appOrder.forEach(appId => {
      const g = appGroups[appId];
      const app = appById[appId];
      const title = app ? app.title : appId;
      // そのアプリを名指しした行が同日に1本だけなら、その原文を意味を保ったまま
      // そのまま使う。複数本ある場合(同じアプリへ複数Phase由来の別々の一文が
      // まだMANUAL_CHANGELOG側で1文へ統合されていない場合)は、無理な自動合成は
      // 行わず、従来通りの一般化文へフォールバックする(44.6/44.7は執筆時に人が
      // 統合する運用を前提としており、本関数は新たな文章生成処理を持たない)。
      const updateText = g.updateLines.length === 1
        ? g.updateLines[0]
        : (g.updateType === 'design' ? `「${title}」を見やすく改善しました` : `「${title}」を改善しました`);
      if (g.releasedHere && g.updatedHere) {
        // 新規公開とその日の改善は意味の異なるsemantic categoryのため、1行へ
        // 一般化して合成せず、2つの別項目として保持する(Phase26-E 44.3/Phase26-F)。
        releaseApps.push({ appId, title });
        detailLines.push(`「${title}」を公開しました`);
        detailLines.push(updateText);
      } else if (g.releasedHere) {
        releaseApps.push({ appId, title });
        detailLines.push(`「${title}」を公開しました`);
      } else {
        updatedOnlyApps.push({ appId, title });
        detailLines.push(updateText);
      }
    });
    siteItems.forEach(s => detailLines.push(s.text));

    // 1行で複数アプリへ言及する原文(例:「AAA」「BBB」設定から〜を修正)は、その同じ
    // 原文がappごとの行として2回積まれうる。情報を落とさない範囲での構造的な整理
    // として、完全一致する行の重複だけを除去する(Phase26-F)。
    const seenDetailLines = new Set();
    const dedupedDetailLines = detailLines.filter(line => {
      if (seenDetailLines.has(line)) return false;
      seenDetailLines.add(line);
      return true;
    });

    const updateCount = dedupedDetailLines.length;
    const isTrivialSingleSiteItem = releaseApps.length === 0 && updatedOnlyApps.length === 0 && siteItems.length === 1;

    // 見出し生成: 固定文言「どのまなを更新しました」は使わず、その日の内容から
    // 短く要約する。非アプリ変更が1件だけの日は、その元のtext(既に人が書いた
    // 要約)をそのまま見出しに使う。
    let text;
    if (isTrivialSingleSiteItem) {
      text = siteItems[0].text;
    } else {
      const clauses = [];
      if (releaseApps.length > 0) {
        clauses.push(releaseApps.length === 1 ? `「${releaseApps[0].title}」を公開` : `新しい教材を${releaseApps.length}つ追加`);
      }
      if (updatedOnlyApps.length > 0) {
        clauses.push(updatedOnlyApps.length === 1 ? `「${updatedOnlyApps[0].title}」を改善` : 'いくつかの教材を改善');
      }
      if (siteItems.length > 0) {
        clauses.push(siteItems.length === 1 ? 'サイトの一部を改善' : 'サイトを改善');
      }
      text = clauses.length > 0 ? clauses.join('し、') + 'しました' : '更新しました';
    }

    const types = nonVerbatimMembers.map(m => m.type);
    const primaryType = TYPE_PRIORITY.find(t => types.includes(t)) || types[0];

    // 単独のsite項目1件だけの日は、見出し自体がその内容そのものなので、同じ文を
    // もう一度「詳細」として展開させる意味のないトグルを出さない(details省略)。
    const mergedItem = isTrivialSingleSiteItem
      ? { date, type: primaryType, text, updateCount }
      : { date, type: primaryType, text, details: dedupedDetailLines, updateCount };
    // verbatim entry(独立item)を先に、非verbatimの集約結果をあとに置く(同日混在は
    // 現状のMANUAL_CHANGELOGには存在しないが、両者の意味を混ぜないための決定的な順序)。
    return [...groupItems, ...verbatimItems, mergedItem];
  });
}

function updateChangelog(apps) {
  const indexPath = './index.html';
  if (!fs.existsSync(indexPath)) return;
  let html = fs.readFileSync(indexPath, 'utf-8');

  const entries = generateChangelog(apps);
  const lines = ['const CHANGELOG = ['];
  for (const e of entries) {
    const parts = [
      `date: ${JSON.stringify(formatDateJP(e.date))}`,
      `type: ${JSON.stringify(e.type)}`,
      `text: ${JSON.stringify(e.text)}`,
    ];
    // details(修正箇所の内訳)がある場合のみ出力。
    // 「バグを修正しました」だけでは利用者に何が直ったか伝わらないため、
    // クリックで開く内訳をここに持たせる。
    const details = Array.isArray(e.details)
      ? e.details.map(d => String(d).trim()).filter(Boolean)
      : [];
    if (details.length > 0) {
      parts.push(`details: ${JSON.stringify(details)}`);
    }
    // entries(CHANGELOG-SAME-DAY-APP-GROUP-1): 同日・同アプリのまとめ項目だけが持つ。
    // 各記録の原文・種別・内訳をそのまま渡し、index.html の changelogItemHTML が展開表示する。
    if (Array.isArray(e.entries) && e.entries.length > 0) {
      parts.push(`entries: ${JSON.stringify(e.entries.map(x => {
        const d = Array.isArray(x.details) ? x.details.map(s => String(s).trim()).filter(Boolean) : [];
        return d.length > 0
          ? { type: x.type, text: x.text, details: d, updateCount: x.updateCount }
          : { type: x.type, text: x.text, updateCount: x.updateCount };
      }))}`);
    }
    // updateCount(Phase26-D2.1): 表示件数(「N件」)は details.length ではなくこの値を
    // 使う。単なる表示行数(グループ見出しを含む)と意味上の更新件数を混同しないため。
    parts.push(`updateCount: ${JSON.stringify(e.updateCount)}`);
    lines.push(`  { ${parts.join(', ')} },`);
  }
  lines.push('];');
  const newArray = lines.join('\n');

  // const CHANGELOG = [ ... ]; を置換
  const start = html.indexOf('const CHANGELOG = [');
  if (start === -1) {
    console.log('⚠️  index.html の CHANGELOG 配列が見つかりません。スキップします。');
    return;
  }
  const end = html.indexOf('];', start) + 2;
  html = html.slice(0, start) + newArray + html.slice(end);
  // VS除去は廃止(絵文字を壊すため)
  html = injectFavicon(html).html; // 冪等(既存があれば置換)
  fs.writeFileSync(indexPath, html, 'utf-8');
  console.log(`✅ index.html の 更新履歴を更新しました (${entries.length}件)`);
}

// ============================================================
//  6. index.html(ホームページ) の OGP画像 と 教材一覧構造化データを更新
//  ・og:image / twitter:image が無ければ追加(あれば冪等に維持)
//  ・全教材を LearningResource の ItemList として構造化データに追加
//    → 「教材ごとにCreativeWork/LearningResourceでマークアップ」の対応
// ============================================================
const HOME_OG_IMAGE = `${BASE_URL}/ogp.png`;

function updateHomepageOgImage(html) {
  let changed = false;
  if (!html.includes('property="og:image"')) {
    const before = html;
    html = html.replace(
      /(<meta[^>]*property="og:locale"[^>]*\/?>)/,
      `$1\n<meta property="og:image" content="${HOME_OG_IMAGE}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">`
    );
    if (html !== before) changed = true;
  }
  if (!html.includes('name="twitter:image"')) {
    const before = html;
    html = html.replace(
      /(<meta[^>]*name="twitter:description"[^>]*\/?>)/,
      `$1\n<meta name="twitter:image" content="${HOME_OG_IMAGE}">`
    );
    if (html !== before) changed = true;
  }
  return { html, changed };
}

function updateHomepageStructuredData(html, apps) {
  const jsonLd = buildMaterialsItemListJsonLd(apps, 'どのまな 一覧');
  return injectStructuredDataBlock(html, jsonLd, 'MATERIALS');
}

// ヒーローの信頼バッジ「教材◯本」(index.html、Phase TOP-RENEWAL-D3で手書き)の件数を
// apps-data.json の教材数へ自動で合わせる(TOP-PAGE-HERO-BADGE-APP-COUNT-1)。
// 件数の数え方は構造化データの numberOfItems・APPS配列・app-intro.html の「すべて」
// タブと同じ apps.length。置き換えるのは数字だけで、文言の形「教材◯本」とタグは変えない。
// バッジがちょうど1つ見つかったときだけ置き換える(0件・複数件なら何もしない)。冪等。
function updateHeroBadgeAppCount(html, apps) {
  const re = /(<span class="hero-badge">教材)(\d+)(本<\/span>)/g;
  const matches = html.match(re) || [];
  if (matches.length !== 1) return { html, status: 'not-found' };
  const next = html.replace(re, `$1${apps.length}$3`);
  return { html: next, status: next === html ? 'unchanged' : 'updated' };
}

// ============================================================
//  トップページ「すべての教材」(ねらい別の全教材一覧)の静的生成(TOP-PAGE-ALL-MATERIALS-LIST-1)
//  ・index.html のマーカー範囲 <!-- all-materials-list: 自動挿入 (generate.js) --> ... <!-- /all-materials-list --> だけを置換する。
//  ・各教材は「主なねらい」(need 配列の先頭)の見出し1つの下にだけ置く(重複なし)。
//  ・見出しのラベルは NEED_SEARCH_LABELS の先頭要素(既存のねらいラベル)を使う。新しいラベル定義は作らない。
//    5番目だけ communicate と choose を1つの見出しにまとめ、表示名は communicate のラベルから導く。
//  ・見出し内の並びは generateAppsArray の生成順(カテゴリ順→order→apps-data.json の記載順)を保つ。
//  ・件数は常にデータから数える。検索・タブ・目的ボタンの絞り込みには連動しない(静的HTML)。冪等。
// ============================================================
const ALL_MATERIALS_START = '<!-- all-materials-list: 自動挿入 (generate.js) -->';
const ALL_MATERIALS_END   = '<!-- /all-materials-list -->';
const ALL_MATERIALS_SKIP_TARGET = 'inputMethodSection'; // 「入力方法から探す」セクションの id
const ALL_MATERIALS_GROUPS = [
  { needs: ['literacy'] },
  { needs: ['numbers'] },
  { needs: ['create'] },
  { needs: ['notice'] },
  { needs: ['communicate', 'choose'], combined: true },
  { needs: ['social'] },
  { needs: ['life'] },
  { needs: ['time'] },
];
function allMaterialsEscape(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function allMaterialsGroupLabel(group) {
  const base = NEED_SEARCH_LABELS[group.needs[0]][0];
  if (!group.combined) return base;
  // 「気持ちを伝える（コミュニケーション）」→「気持ちを伝える・えらぶ（コミュニケーション）」
  const i = base.indexOf('（');
  return i === -1 ? base + '・えらぶ' : base.slice(0, i) + '・えらぶ' + base.slice(i);
}
function buildAllMaterialsBlock(apps) {
  const ordered = generateAppsArray(apps).mapped;
  const primary = app => (app.need && app.need[0]) || '';
  const claimed = new Set();
  const groupsHtml = [];
  for (const group of ALL_MATERIALS_GROUPS) {
    const members = ordered.filter(app => group.needs.includes(primary(app)));
    members.forEach(app => claimed.add(app.id));
    const items = members.map(app => {
      const iconFile = './assets/icons/' + app.id + '.png';
      const icon = fs.existsSync(iconFile)
        ? '<img class="all-materials-icon" src="assets/icons/' + allMaterialsEscape(app.id) + '.png" alt="" width="48" height="48" loading="lazy" decoding="async">'
        : '<span class="all-materials-icon all-materials-icon--text" aria-hidden="true">' + allMaterialsEscape(app.icon || '') + '</span>';
      return '      <li><a class="all-materials-item" href="app-details/' + allMaterialsEscape(app.filename) + '-detail.html">' +
             icon + '<span class="all-materials-name">' + allMaterialsEscape(app.title) + '</span></a></li>';
    });
    groupsHtml.push(
      '    <div class="all-materials-group">\n' +
      '      <h3 class="all-materials-heading">' + allMaterialsEscape(allMaterialsGroupLabel(group)) +
      '<span class="all-materials-count">' + members.length + '本</span></h3>\n' +
      '      <ul class="all-materials-list">\n' + items.join('\n') + '\n      </ul>\n' +
      '    </div>');
  }
  const unclaimed = ordered.filter(app => !claimed.has(app.id));
  if (unclaimed.length > 0) {
    console.log('⚠️  「すべての教材」: 主なねらいがどの見出しにも属さない教材があります: ' + unclaimed.map(a => a.id + '(' + primary(a) + ')').join(', '));
  }
  const total = ordered.length - unclaimed.length;
  return [
    '    <p class="all-materials-lead">全' + total + '本の教材を、ねらいごとに並べています。教科や自立活動の区分の言葉もあわせて書いています。</p>',
    '    <a class="all-materials-skip" href="#' + ALL_MATERIALS_SKIP_TARGET + '">教材の一覧を飛ばす</a>',
    groupsHtml.join('\n'),
  ].join('\n');
}
function updateAllMaterialsList(html, apps) {
  const s = html.indexOf(ALL_MATERIALS_START);
  const e = html.indexOf(ALL_MATERIALS_END);
  if (s === -1 || e === -1 || e < s || html.indexOf(ALL_MATERIALS_START, s + 1) !== -1) {
    return { html, status: 'not-found' };
  }
  const next = html.slice(0, s + ALL_MATERIALS_START.length) + '\n' + buildAllMaterialsBlock(apps) + '\n    ' + html.slice(e);
  return { html: next, status: next === html ? 'unchanged' : 'updated' };
}

function updateHomepageSEO(apps) {
  const indexPath = './index.html';
  if (!fs.existsSync(indexPath)) {
    console.log('⚠️  index.html が見つかりません。スキップします(ホームページSEO更新)。');
    return;
  }
  let html = fs.readFileSync(indexPath, 'utf-8');

  const ogRes = updateHomepageOgImage(html);
  html = ogRes.html;

  html = updateHomepageStructuredData(html, apps);

  const badgeRes = updateHeroBadgeAppCount(html, apps);
  html = badgeRes.html;

  const allRes = updateAllMaterialsList(html, apps);
  html = allRes.html;

  fs.writeFileSync(indexPath, html, 'utf-8');
  if (allRes.status === 'not-found') {
    console.log('⚠️  index.html の「すべての教材」一覧マーカーが見つからない(または複数ある)ため、一覧の生成をスキップしました。');
  } else {
    console.log(`✅ index.html の「すべての教材」一覧を${allRes.status === 'updated' ? '更新' : '維持'}しました`);
  }
  if (badgeRes.status === 'not-found') {
    console.log('⚠️  index.html のヒーロー信頼バッジ「教材◯本」が見つからない(または複数ある)ため、件数の自動更新をスキップしました。');
  } else {
    console.log(`✅ index.html のヒーロー信頼バッジを「教材${apps.length}本」に${badgeRes.status === 'updated' ? '更新' : '維持'}しました`);
  }
  console.log(`✅ index.html のホームページSEOを更新しました(og:image${ogRes.changed ? '追加' : '維持'} / 教材${apps.length}件のLearningResource構造化データ)`);
}

// ============================================================
//  実行
// ============================================================

// 1. 詳細ページ生成
let count = 0;
for (const app of apps) {
  let html      = generateDetailHTML(app);
  html          = injectFavicon(html).html; // ファビコン注入
  if (TRIM_GENERATED_BLANK_LINE_WS_APPS.has(app.filename)) {
    html = html.replace(/^[ \t]+$/gm, ''); // この教材の生成物のみ、空白だけの行から行末空白を除去(上のSet定義コメント参照)
  }
  const outPath = path.join(outDir, `${app.filename}-detail.html`);
  fs.writeFileSync(outPath, html, 'utf-8');
  console.log(`✅ 生成: ${app.filename}-detail.html`);
  count++;
}
console.log(`\n詳細ページ: ${count}件生成 → ${outDir}/`);

// 2. index.html の APPS 配列を更新
const appsResult = generateAppsArray(apps);
updateIndexHTML(appsResult);

// 3. app-intro.html の panel-all を更新
updateAppIntroHTML(apps);

// 5. index.html の 更新履歴を更新
updateChangelog(apps);

// 6. index.html のOGP画像・教材一覧構造化データ(ItemList/LearningResource)を更新
updateHomepageSEO(apps);

// 7. 個別アプリHTML(ルート直下の*.html)にファビコンを一括挿入
//    対象: apps-data.json に filename が登録されているアプリの本体HTML
//    対象外: index.html, app-intro.html, app-register.html(ツール本体)
injectFaviconToAppHtmls(apps);

// 8. 個別アプリHTML(ルート直下の*.html)にホームボタンを一括挿入
//    対象: apps-data.json に filename が登録されているアプリの本体HTML
//    対象外: index.html, app-intro.html, app-register.html(ツール本体)、
//           および既に独自のトップリンクを実装済みのアプリ(HOME_BTN_SKIP_APPS)
injectHomeButtonToAppHtmls(apps);

// 9. 個別アプリHTML(ルート直下の*.html)に全画面表示・画面ロックボタンを一括挿入
//    対象外: 既に独自実装済みのアプリ(FS_SKIP_APPS / LOCK_SKIP_APPS)
injectLockFsButtonToAppHtmls(apps);

// 9b. つかいかたボタン(#donomanaHelpBtn)を、教材側に置かれたマーカーの位置で一括再生成する(周辺ボタン共通化 束2)
//     位置(DOM順)は教材側のマーカーが決める。説明文・パネル・開く処理は教材側のまま。
injectHelpButtonToAppHtmls(apps);

// 9c. つかいかたの説明の最後へ「がめんの ボタン」の説明を追記する(周辺ボタン共通化 束5)。位置は教材側のマーカーが決める
injectHelpChromeNoteToAppHtmls(apps);

// 10. 個別アプリHTML(ルート直下の*.html)に統一アクセシビリティパネルを一括挿入
//     既存のスイッチスキャン・視線入力等はそのまま残し、並行して動作させる
injectA11yPanelToAppHtmls(apps);

// 個別アプリHTML(ルート直下の*.html)にAnnouncement共通ヘルパー(donomanaAnnounce)を一括挿入
//     除外リストなし。全アプリへ配布する(既存 donomanaAnnounceA11y / donomanaLockToast はそのまま維持)
injectAnnounceHelperToAppHtmls(apps);

// 個別アプリHTML(ルート直下の*.html)にDesign Token(角丸・フォーカス共通CSS変数)を一括挿入
//     除外リストなし。:root の変数定義のみのため既存表示には影響しない
injectDesignTokensToAppHtmls(apps);

// Donomana Gaze Foundation(Phase M11.4-A PoC)をGAZE_SHARED_FOUNDATION_APPSに
//     登録したアプリのみへ挿入。SAFE TO SHARE分類の定数・純粋関数・CSSのみ対象
//     (docs/design-system/donomana-gaze-accessibility-standard-v1_0.md §33.3-33.4)
injectGazeSharedFoundationToAppHtmls(apps);

// Donomana Learning Record Foundation(Phase T5-B PoC)をLEARNING_RECORD_FOUNDATION_APPSに
//     登録したアプリのみへ挿入。readLog/writeLog/addLog/clearLog相当のI/Oメカニクスと
//     schemaVersion fallback・CSV組み立てのみ共有する
//     (docs/design-system/donomana-learning-record-standard-v1_0.md)
injectLearningRecordFoundationToAppHtmls(apps);
injectRecordLockCoreToLearningRecords();

// Phase RECORD-NAV-1: LEARNING_RECORD_FOUNDATION_APPS(上記と同一Set)のみへ
//     「📊 学習のきろく」共通chrome導線を注入(既存Home/Lock/FS/A11yボタンと
//     同じマーカー方式・同じSwitch Scan規約)
injectRecordNavButtonToAppHtmls(apps);

// 11. 個別アプリHTML(ルート直下の*.html)にcanonical/meta descriptionを一括挿入
//     アプリ本体ページと詳細ページが同じ検索語で評価を分け合う(カニバリゼーション)のを防ぐため、
//     本体ページのcanonicalは詳細ページに向ける(検索評価を詳細ページへ統合する)
injectSeoTagsToAppHtmls(apps);

// PWA(Phase T9-B): 静的ページ(apps-data.json未登録)へmanifest link/
// theme-colorを冪等注入する。docs/design-system/
// donomana-pwa-architecture-v1_0.md §2.3で判明したgapの解消。
injectMarkedBlockToFiles(
  PWA_MANIFEST_TARGET_FILES, PWA_MANIFEST_TAGS,
  '<!-- pwa-manifest: 自動挿入 (generate.js) -->', '<!-- /pwa-manifest -->',
  '静的ページへのPWA manifest link注入'
);

// PWA(Phase T9-B): Service Worker登録scriptをTop + Pilot 3ページにのみ
// 注入する。全35アプリへの個別貼付は禁止(§21)。
injectMarkedBlockToFiles(
  PWA_REGISTER_TARGET_FILES, PWA_REGISTER_TAGS,
  '<!-- pwa-register: 自動挿入 (generate.js) -->', '<!-- /pwa-register -->',
  'Pilotページへのservice worker登録script注入'
);

// 12. sitemap.xml を自動生成
//     手動管理だとアプリ追加時に載せ忘れる(実際 ongaku-app / wizard が漏れていた)ため、
//     apps-data.json + 固定ページ一覧から毎回生成し直す。
//     ※ 呼び出しはファイル末尾(定数定義のあと)。他のHTML書き換えが全て終わってから実行する
//        ことで、lastmodに今回の更新日が正しく反映される。

// ============================================================
//  sitemap.xml 自動生成
// ============================================================
// 各アプリの優先度は apps-data.json の sitemapPriority で管理(未指定なら0.7)。
// 詳細ページはアプリ本体より0.1高い(検索評価を詳細ページに寄せる方針のため)。
const SITEMAP_STATIC_PAGES = [
  { url: '',                       priority: 1.0, changefreq: 'weekly'  }, // トップ
  { url: 'app-intro.html',         priority: 0.9, changefreq: 'weekly'  },
  { url: 'input-support-guide.html', priority: 0.9, changefreq: 'monthly' },
  { url: 'switch-gaze-guide.html', priority: 0.9, changefreq: 'monthly' },
  { url: 'about.html',             priority: 0.8, changefreq: 'monthly' },
  { url: 'philosophy.html',        priority: 0.8, changefreq: 'monthly' },
  { url: 'wizard.html',            priority: 0.8, changefreq: 'monthly' },
  { url: 'learning-records.html',  priority: 0.7, changefreq: 'monthly' },
  { url: 'offline-guide.html',     priority: 0.6, changefreq: 'monthly' },
  { url: 'home-screen-guide.html', priority: 0.6, changefreq: 'monthly' },
  { url: 'related-sites.html',     priority: 0.5, changefreq: 'monthly' },
  { url: 'terms.html',             priority: 0.5, changefreq: 'monthly' },
];

// 意図的にsitemapへ載せないページ(未完成・非公開・検証用など)
const SITEMAP_EXCLUDE = new Set([
  'sugoroku-online.html',
  'switch-training-app.html',
  'app-register.html',
  '404.html',
]);

// lastmod は「そのファイルが最後にコミットされた日」を使う。
// 注意: fs.statSync().mtime を使ってはいけない。GitHub Actions の actions/checkout は
// 全ファイルのmtimeをチェックアウト時刻にリセットするため、CIで実行するたびに全URLの
// lastmodが「今日」になり、毎回sitemap全体が書き換わってしまう(検索エンジンに対して
// 「全ページが毎日更新された」と誤った信号を送ることになる)。
// git が使えない環境(zip配布の手元実行など)ではmtimeにフォールバックする。
const { execFileSync } = require('child_process');
let _gitAvailable = null;

function gitLastCommitDate(filePath) {
  if (_gitAvailable === false) return null;
  try {
    const out = execFileSync(
      'git', ['log', '-1', '--format=%cs', '--', filePath],
      { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    _gitAvailable = true;
    return /^\d{4}-\d{2}-\d{2}$/.test(out) ? out : null;
  } catch (e) {
    _gitAvailable = false;
    return null;
  }
}

function sitemapLastmod(filePath) {
  const fromGit = gitLastCommitDate(filePath);
  if (fromGit) return fromGit;
  try {
    return fs.statSync(filePath).mtime.toISOString().slice(0, 10);
  } catch (e) {
    return null;
  }
}

function generateSitemap(apps) {
  const entries = [];

  // 固定ページ
  for (const p of SITEMAP_STATIC_PAGES) {
    if (SITEMAP_EXCLUDE.has(p.url)) continue;
    const file = p.url === '' ? './index.html' : `./${p.url}`;
    if (!fs.existsSync(file)) {
      console.log(`  ⚠️  sitemap: ${p.url || 'index.html'} が見つかりません(スキップ)`);
      continue;
    }
    entries.push({
      loc: `${BASE_URL}/${p.url}`,
      lastmod: sitemapLastmod(file),
      changefreq: p.changefreq,
      priority: p.priority.toFixed(1),
    });
  }

  // アプリ本体ページ + 詳細ページ
  for (const app of apps) {
    const appFile    = `./${app.filename}.html`;
    const detailFile = `./app-details/${app.filename}-detail.html`;
    const appPri     = typeof app.sitemapPriority === 'number' ? app.sitemapPriority : 0.7;
    const detailPri  = Math.min(appPri + 0.1, 1.0);

    if (SITEMAP_EXCLUDE.has(`${app.filename}.html`)) continue;

    if (fs.existsSync(appFile)) {
      entries.push({
        loc: `${BASE_URL}/${app.filename}.html`,
        lastmod: sitemapLastmod(appFile),
        changefreq: 'monthly',
        priority: appPri.toFixed(1),
      });
    } else {
      console.log(`  ⚠️  sitemap: ${app.filename}.html が見つかりません(スキップ)`);
    }

    if (fs.existsSync(detailFile)) {
      entries.push({
        loc: `${BASE_URL}/app-details/${app.filename}-detail.html`,
        lastmod: sitemapLastmod(detailFile),
        changefreq: 'monthly',
        priority: detailPri.toFixed(1),
      });
    } else {
      console.log(`  ⚠️  sitemap: ${app.filename}-detail.html が見つかりません(スキップ)`);
    }
  }

  // 優先度の高い順 → 同順位はURL順(生成結果を安定させ、無駄なdiffを防ぐ)
  entries.sort((a, b) =>
    (parseFloat(b.priority) - parseFloat(a.priority)) || a.loc.localeCompare(b.loc)
  );

  const body = entries.map(e => {
    const lines = [
      '  <url>',
      `    <loc>${e.loc}</loc>`,
    ];
    if (e.lastmod) lines.push(`    <lastmod>${e.lastmod}</lastmod>`);
    lines.push(`    <changefreq>${e.changefreq}</changefreq>`);
    lines.push(`    <priority>${e.priority}</priority>`);
    lines.push('  </url>');
    return lines.join('\n');
  }).join('\n');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- このファイルは generate.js が自動生成しています。直接編集しないでください。 -->',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    body,
    '</urlset>',
    ''
  ].join('\n');

  const prev = fs.existsSync('./sitemap.xml') ? fs.readFileSync('./sitemap.xml', 'utf-8') : '';
  if (prev !== xml) {
    fs.writeFileSync('./sitemap.xml', xml, 'utf-8');
    console.log(`\n🗺  sitemap.xml を生成しました (${entries.length}件のURL)`);
  } else {
    console.log(`\n🗺  sitemap.xml は既に最新です (${entries.length}件のURL)`);
  }
}

// ============================================================
//  個別アプリHTMLに対するcanonical/meta description一括注入
// ============================================================
function injectSeoTagsToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  const startMark = '<!-- seo-tags: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /seo-tags -->';
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    const canonicalUrl = `${BASE_URL}/app-details/${app.filename}-detail.html`;
    const desc = (app.summary || '').replace(/\s+/g, '').slice(0, 110) + ' 特別支援教育向けの無料Webアプリ。インストール不要でブラウザからすぐ使えます。';
    const block = [
      startMark,
      `<link rel="canonical" href="${canonicalUrl}">`,
      `<meta name="description" content="${desc}">`,
      endMark
    ].join('\n');
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      let html = original;
      const startIdx = html.indexOf(startMark);
      if (startIdx !== -1) {
        const endIdx = html.indexOf(endMark, startIdx);
        if (endIdx !== -1) html = html.slice(0, startIdx) + block + html.slice(endIdx + endMark.length);
      } else {
        // </title> の直後、なければ<head>直後に挿入
        const titleEnd = html.indexOf('</title>');
        const headMatch = html.match(/<head[^>]*>/);
        const insertAt = titleEnd !== -1 ? titleEnd + '</title>'.length
                       : headMatch ? headMatch.index + headMatch[0].length : -1;
        if (insertAt === -1) { skipped++; log.push(`  ⚠️  ${fname} (head/title未検出)`); continue; }
        html = html.slice(0, insertAt) + '\n' + block + html.slice(insertAt);
      }
      if (html !== original) {
        fs.writeFileSync(filePath, html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname}`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n🔗 個別アプリHTML へのcanonical/description挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}

// 11b. Service Worker の事前キャッシュ一覧とビルドID(キャッシュ名)を生成(オフライン束A)。
//      ・一覧の元: service-worker.js の PILOT_PATHS / PILOT_DETAIL_PATHS(手書きの1か所)が指すページが
//        読み込む、同一サイトのスクリプト。learning-records.html の記録用JSも、ここから自動で入る。
//      ・ビルドID: 事前キャッシュ対象(ページ・スクリプト・offline.html・manifest)の内容のハッシュ。
//        内容が変わらなければ同じ値になる(毎回キャッシュを作り直さない)。変われば service-worker.js が
//        変わり、新しいSWが入って、古い donomana-shell-* は activate で消える。
//      ・全HTML書き換えのあと、sitemap生成の前に実行する(ハッシュが最終内容を見るため)。
//      ・対象ファイルが存在しなければ、ここで失敗させる(存在しないURLで install が失敗するのを防ぐ)。
function injectServiceWorkerPrecacheBuild() {
  const crypto = require('crypto');
  const SW = './service-worker.js';
  const MARK_S = '/* precache-build: 自動挿入 (generate.js) */';
  const MARK_E = '/* /precache-build */';
  const sw = fs.readFileSync(SW, 'utf-8');
  const readList = (name) => {
    const m = sw.match(new RegExp('var ' + name + ' = \\[([^\\]]*)\\]'));
    if (!m) throw new Error('service-worker.js に ' + name + ' が見つかりません');
    return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  };
  const pages = readList('PILOT_PATHS').concat(readList('PILOT_DETAIL_PATHS'));
  const optional = readList('OPTIONAL_PRECACHE_URLS');
  const toFile = (url) => (url === '/' ? 'index.html' : url.replace(/^\//, ''));
  const scripts = new Set();
  for (const url of pages) {
    const file = toFile(url);
    if (!fs.existsSync(file)) throw new Error('事前キャッシュ対象のページがありません: ' + url);
    const html = fs.readFileSync(file, 'utf-8');
    for (const m of html.matchAll(/<script\b[^>]*?\bsrc="([^"]+)"/g)) {
      const src = m[1];
      if (/^(https?:)?\/\//.test(src) || src.startsWith('data:')) continue; // 外部・data: は対象外
      const clean = src.split('#')[0].split('?')[0];
      const abs = clean.startsWith('/') ? clean : path.posix.join('/', path.posix.dirname(url), clean);
      scripts.add(path.posix.normalize(abs));
    }
  }
  const scriptList = [...scripts].sort();
  const all = [...new Set(pages.concat(scriptList, optional))].sort();
  const lines = [];
  for (const url of all) {
    const file = toFile(url);
    if (!fs.existsSync(file)) throw new Error('事前キャッシュ対象のファイルがありません: ' + url);
    // トップページ(index.html。事前キャッシュ一覧では '/' で表す)の内容は、ビルドIDのハッシュ入力から除く。
    // 理由: トップは更新履歴・お知らせの変更だけでほぼ毎日変わり、そのたびに「新しいバージョンがあります」の
    // 更新表示が出てしまうため。事前キャッシュの一覧(pages/scriptList)にはトップも、トップが読むスクリプトも残す。
    // 除くのは index.html だけ(教材・詳細ページ・learning-records・offline.html・manifest・スクリプトは入力に残す)。
    // 制約: トップだけが変わった場合、オフラインのトップは古いまま残りうる(オンラインで開けば訪問時キャッシュが更新される)。
    if (file === 'index.html') continue;
    lines.push(url + '\0' + crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  }
  const buildId = crypto.createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12);
  const block = [
    MARK_S,
    "var PRECACHE_BUILD_ID = '" + buildId + "';",
    'var GENERATED_PRECACHE_SCRIPTS = [',
    scriptList.map(u => "  '" + u + "'").join(',\n'),
    '];',
    MARK_E
  ].join('\n');
  const i = sw.indexOf(MARK_S), j = sw.indexOf(MARK_E);
  if (i < 0 || j < 0 || j < i) throw new Error('service-worker.js に precache-build マーカーがありません');
  const next = sw.slice(0, i) + block + sw.slice(j + MARK_E.length);
  if (next !== sw) {
    fs.writeFileSync(SW, next, 'utf-8');
    console.log(`\n🛰  service-worker.js の事前キャッシュを更新しました (build ${buildId}, スクリプト${scriptList.length}件)`);
  } else {
    console.log(`\n🛰  service-worker.js の事前キャッシュは既に最新です (build ${buildId}, スクリプト${scriptList.length}件)`);
  }
}
injectServiceWorkerPrecacheBuild();

// 12. sitemap.xml を自動生成(全HTML書き換え完了後に実行)
generateSitemap(apps);

console.log('\n🎉 完了！');

// ============================================================
//  個別アプリHTMLに対する統一アクセシビリティパネル一括注入
// ============================================================
function injectA11yPanelToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  const startMark = '<!-- a11y-panel: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /a11y-panel -->';
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      const includeSR = !SR_SKIP_APPS.has(app.filename);
      const panelHTML = buildA11yPanelHTML(includeSR, app.filename);
      let html = original;
      const startIdx = html.indexOf(startMark);
      if (startIdx !== -1) {
        const endIdx = html.indexOf(endMark, startIdx);
        if (endIdx !== -1) html = html.slice(0, startIdx) + panelHTML + html.slice(endIdx + endMark.length);
      } else {
        const bodyMatch = html.match(/<body[^>]*>/);
        if (bodyMatch) {
          const insertAt = bodyMatch.index + bodyMatch[0].length;
          html = html.slice(0, insertAt) + '\n' + panelHTML + html.slice(insertAt);
        }
      }
      if (TRIM_GENERATED_BLANK_LINE_WS_APPS.has(app.filename)) {
        html = html.replace(/^[ \t]+$/gm, ''); // この教材の生成物のみ、空白だけの行から行末空白を除去(TRIM_GENERATED_BLANK_LINE_WS_APPS定義コメント参照)
      }
      if (TRIM_GENERATED_TRAILING_WS_APPS.has(app.filename)) {
        html = html.replace(/[ \t]+$/gm, ''); // この教材の生成物のみ、行末の空白を除去(TRIM_GENERATED_TRAILING_WS_APPS定義コメント参照)
      }
      if (html !== original) {
        fs.writeFileSync(filePath, html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname}`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n⚙ 個別アプリHTML への統一アクセシビリティパネル挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}

// ============================================================
//  個別アプリHTMLに対するAnnouncement共通ヘルパー(donomanaAnnounce)一括注入
//  ・対象: apps-data.json に登録された全アプリ(除外リストなし)
//  ・対象外: index.html, app-intro.html, app-register.html
// ============================================================
function injectAnnounceHelperToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  const startMark = '<!-- announce-helper: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /announce-helper -->';
  const block = buildAnnounceHelperHTML();
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      let html = original;
      const startIdx = html.indexOf(startMark);
      if (startIdx !== -1) {
        const endIdx = html.indexOf(endMark, startIdx);
        if (endIdx !== -1) html = html.slice(0, startIdx) + block + html.slice(endIdx + endMark.length);
      } else {
        const bodyMatch = html.match(/<body[^>]*>/);
        if (bodyMatch) {
          const insertAt = bodyMatch.index + bodyMatch[0].length;
          html = html.slice(0, insertAt) + '\n' + block + html.slice(insertAt);
        }
      }
      if (html !== original) {
        fs.writeFileSync(filePath, html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname}`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n📢 個別アプリHTML への Announcement共通ヘルパー挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}

// ============================================================
//  個別アプリHTMLに対するDesign Token(角丸・フォーカス共通CSS変数)一括注入
//  ・対象: apps-data.json に登録された全アプリ(除外リストなし)
//  ・対象外: index.html, app-intro.html, app-register.html
//  ・:root の変数定義のみを配布し、既存CSSへの影響はない(表示は変わらない)
// ============================================================
function injectDesignTokensToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  const startMark = '<!-- design-tokens: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /design-tokens -->';
  const block = buildDesignTokensHTML();
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      let html = original;
      const startIdx = html.indexOf(startMark);
      if (startIdx !== -1) {
        const endIdx = html.indexOf(endMark, startIdx);
        if (endIdx !== -1) html = html.slice(0, startIdx) + block + html.slice(endIdx + endMark.length);
      } else {
        // </title> の直後、なければ<head>直後に挿入(既存スタイルより前に置く)
        const titleEnd = html.indexOf('</title>');
        const headMatch = html.match(/<head[^>]*>/);
        const insertAt = titleEnd !== -1 ? titleEnd + '</title>'.length
                       : headMatch ? headMatch.index + headMatch[0].length : -1;
        if (insertAt === -1) { skipped++; log.push(`  ⚠️  ${fname} (head/title未検出)`); continue; }
        html = html.slice(0, insertAt) + '\n' + block + html.slice(insertAt);
      }
      if (html !== original) {
        fs.writeFileSync(filePath, html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname}`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n🎛 個別アプリHTML への Design Token挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}

// ============================================================
//  個別アプリHTMLに対する全画面表示・画面ロックボタン一括注入
// ============================================================
// ============================================================
//  ❓ つかいかたボタン(周辺ボタン共通化 束2)
//  ・ボタンだけを共通化する。説明文・パネル・開く処理(ID #donomanaHelpBtn で結ぶ)・aria-expanded の更新は教材側のまま
//  ・位置(DOM順=Tab/走査の順)は、教材側に置いた <!-- help-btn: 自動挿入 (generate.js) --> ... <!-- /help-btn --> の位置のまま。
//    マーカーが無い教材には挿入しない(位置を勝手に決めない)。
//  ・ロック・全画面クラスター(右上)を左へ押し出すずらしCSSと、ボタンのフォーカス枠もこのブロックに含める
//  ・目印 data-donomana-chrome="help"(束1の「かくす」「うすく」の対象)
//  ・教材ごとの差異(現行の手書きの値をそのまま写す):
//      controls  : aria-controls の値(開く先の ID)
//      plain     : true なら type="button" で scannable / data-scan を付けない(現行の cashless / ringo-potton)
//      tabindex0 : true なら tabindex="0"(現行の hiragana-learn / katakana)
//      onclick   : 指定があれば onclick 属性(現行の janken)
//  走査候補への入り方(scannable の有無・ID直接追加)はこの束では変えない(統一は束4)。
// ============================================================
function buildHelpBtnHTML(cfg) {
  const attrs = ['id="donomanaHelpBtn"', 'data-donomana-chrome="help"'];
  if (cfg.plain) attrs.push('type="button"');
  else attrs.push('class="scannable"', 'data-scan="1"');
  if (cfg.tabindex0) attrs.push('tabindex="0"');
  attrs.push(
    'aria-label="つかいかた"', 'aria-expanded="false"',
    `aria-controls="${cfg.controls}"`, 'title="つかいかた"'
  );
  if (cfg.onclick) attrs.push(`onclick="${cfg.onclick}"`);
  attrs.push('style="min-width:44px;min-height:44px;border-radius:50%;border:none;background:rgba(255,255,255,0.92);font-size:18px;font-weight:900;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.2);display:flex;align-items:center;justify-content:center;"');
  return [
    HELP_BTN_START,
    '<style>',
    '  #donomanaHelpBtn:focus-visible{outline:3px solid #00A99D;outline-offset:2px;}',
    '  div:has(> #donomanaLockBtn){right:64px!important;}',
    '</style>',
    '<div style="position:fixed;top:64px;right:12px;z-index:99999;">',
    `  <button ${attrs.join(' ')}>❓</button>`,
    '</div>',
    HELP_BTN_END
  ].join('\n');
}
function injectHelpButtonToAppHtmls(apps) {
  let updated = 0, skipped = 0, noMarker = 0, notFound = 0;
  const log = [];
  const targets = apps.filter(a => HELP_BTN_APPS[a.filename]);
  for (const app of targets) {
    const fname = `${app.filename}.html`;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    const original = fs.readFileSync(filePath, 'utf-8');
    const startIdx = original.indexOf(HELP_BTN_START);
    const endIdx = startIdx === -1 ? -1 : original.indexOf(HELP_BTN_END, startIdx);
    if (startIdx === -1 || endIdx === -1) {
      noMarker++; log.push(`  ❌ ${fname} (help-btn のマーカーがありません。位置を決めるため教材側にマーカーを置いてください)`);
      continue;
    }
    const html = original.slice(0, startIdx) + buildHelpBtnHTML(HELP_BTN_APPS[app.filename]) + original.slice(endIdx + HELP_BTN_END.length);
    if (html !== original) { fs.writeFileSync(filePath, html, 'utf-8'); updated++; log.push(`  ✅ ${fname}`); }
    else { skipped++; log.push(`  ⏭️  ${fname} (既に最新)`); }
  }
  console.log(`\n❓ つかいかたボタンの再生成: 対象${targets.length}件(設定表${Object.keys(HELP_BTN_APPS).length}件), ${updated}件更新, ${skipped}件スキップ, マーカー無し${noMarker}件, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') log.forEach(l => console.log(l));
  else log.filter(l => l.includes('❌')).forEach(l => console.log(l));
}

// ============================================================
//  つかいかたの説明への追記(周辺ボタン共通化 束5)
//  ・「がめんの ボタン」を薄く・隠せることと、隠したときの戻し方の説明。文案はユーザー承認済み・一字も変えない
//  ・位置は、教材側の説明の最後に置いた <!-- help-chrome-note: 自動挿入 (generate.js) --> ... <!-- /help-chrome-note --> の位置のまま。
//    マーカーが無い教材には挿入しない(位置を勝手に決めない)。説明の既存の部分は変えない
//  ・見出しと囲みは18教材で同じ形(HELP_CHROME_NOTE_WRAP)
// ============================================================
function injectHelpChromeNoteToAppHtmls(apps) {
  let updated = 0, skipped = 0, noMarker = 0;
  const targets = apps.filter(a => HELP_BTN_APPS[a.filename]);
  for (const app of targets) {
    const filePath = `./${app.filename}.html`;
    if (!fs.existsSync(filePath)) continue;
    const original = fs.readFileSync(filePath, 'utf-8');
    const s = original.indexOf(HELP_CHROME_NOTE_START);
    const e = s === -1 ? -1 : original.indexOf(HELP_CHROME_NOTE_END, s);
    if (s === -1 || e === -1) { noMarker++; console.log(`  ❌ ${app.filename}.html (help-chrome-note のマーカーがありません。位置を決めるため教材側にマーカーを置いてください)`); continue; }
    const wrap = HELP_CHROME_NOTE_WRAP;
    const html = original.slice(0, s) + HELP_CHROME_NOTE_START + '\n' + wrap(HELP_CHROME_NOTE_TEXT) + '\n' + original.slice(e);
    if (html !== original) { fs.writeFileSync(filePath, html, 'utf-8'); updated++; } else skipped++;
  }
  console.log(`\n📖 つかいかたの「がめんの ボタン」追記: 対象${targets.length}件, ${updated}件更新, ${skipped}件スキップ, マーカー無${noMarker}件`);
}

function injectLockFsButtonToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  const startMark = '<!-- lock-fs-btn: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /lock-fs-btn -->';
  let updated = 0, skipped = 0, notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    const needFs   = !FS_SKIP_APPS.has(app.filename);
    const needLock = !LOCK_SKIP_APPS.has(app.filename);
    const block = buildLockFsHTML(needFs, needLock);
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) { notFound++; log.push(`  ⏭️  ${fname} (ファイルなし)`); continue; }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      let html = original;
      const startIdx = html.indexOf(startMark);
      if (!block) {
        // 両方とも既存実装がある場合、以前挿入したブロックが残っていれば除去
        if (startIdx !== -1) {
          const endIdx = html.indexOf(endMark, startIdx);
          if (endIdx !== -1) html = html.slice(0, startIdx) + html.slice(endIdx + endMark.length);
        }
      } else if (startIdx !== -1) {
        const endIdx = html.indexOf(endMark, startIdx);
        if (endIdx !== -1) html = html.slice(0, startIdx) + block + html.slice(endIdx + endMark.length);
      } else {
        const bodyMatch = html.match(/<body[^>]*>/);
        if (bodyMatch) {
          const insertAt = bodyMatch.index + bodyMatch[0].length;
          html = html.slice(0, insertAt) + '\n' + block + html.slice(insertAt);
        }
      }
      if (html !== original) {
        fs.writeFileSync(filePath, html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname} (fs=${needFs?'追加':'既存'}, lock=${needLock?'追加':'既存'})`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新 または対象外)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n⛶🔒 個別アプリHTML への全画面/ロックボタン挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}

// ============================================================
//  🏠 ホームボタン: 全ページ共通のフローティングボタンを注入する
//  ・サイトルート(https://donomana.jp/)へ戻れるよう、
//    各アプリ画面の左上に固定表示する
//  ・既に自前のトップリンクを実装しているアプリはスキップする
// ============================================================
// HTML文字列に対してホームボタンを冪等に注入する(favicon注入と同じマーカー方式)
function injectHomeButton(html) {
  if (typeof html !== 'string') return { html, action: 'skipped' };
  const startMark = '<!-- home-btn: 自動挿入 (generate.js) -->';
  const endMark   = '<!-- /home-btn -->';
  const startIdx = html.indexOf(startMark);
  if (startIdx !== -1) {
    const endIdx = html.indexOf(endMark, startIdx);
    if (endIdx !== -1) {
      const tail = endIdx + endMark.length;
      const newHtml = html.slice(0, startIdx) + HOME_BTN_HTML + html.slice(tail);
      return { html: newHtml, action: 'replaced' };
    }
  }
  // 新規挿入: <body ...> の直後
  const bodyMatch = html.match(/<body[^>]*>/);
  if (!bodyMatch) return { html, action: 'no-body' };
  const insertAt = bodyMatch.index + bodyMatch[0].length;
  const newHtml = html.slice(0, insertAt) + '\n' + HOME_BTN_HTML + html.slice(insertAt);
  return { html: newHtml, action: 'inserted' };
}

// ============================================================
//  個別アプリHTMLに対するホームボタン一括注入
// ============================================================
function injectHomeButtonToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  let updated = 0;
  let skipped = 0;
  let notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    if (HOME_BTN_SKIP_APPS.has(app.filename)) {
      skipped++;
      log.push(`  ⏭️  ${fname} (既に独自実装のためスキップ)`);
      continue;
    }
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) {
      notFound++;
      log.push(`  ⏭️  ${fname} (ファイルなし)`);
      continue;
    }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      const result = injectHomeButton(original);
      if (result.action === 'skipped' || result.action === 'no-body') {
        skipped++;
        log.push(`  ⚠️  ${fname} (${result.action})`);
        continue;
      }
      if (result.html !== original) {
        fs.writeFileSync(filePath, result.html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname} (${result.action})`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n🏠 個別アプリHTML へのホームボタン挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}

// ============================================================
//  個別アプリHTMLに対するファビコン一括注入
// ============================================================
function injectFaviconToAppHtmls(apps) {
  const skipFiles = new Set(['index.html', 'app-intro.html', 'app-register.html']);
  let updated = 0;
  let skipped = 0;
  let notFound = 0;
  const log = [];
  for (const app of apps) {
    const fname = `${app.filename}.html`;
    if (skipFiles.has(fname)) continue;
    const filePath = `./${fname}`;
    if (!fs.existsSync(filePath)) {
      notFound++;
      log.push(`  ⏭️  ${fname} (ファイルなし)`);
      continue;
    }
    try {
      const original = fs.readFileSync(filePath, 'utf-8');
      const result = injectFavicon(original);
      if (result.action === 'skipped' || result.action === 'no-head') {
        skipped++;
        log.push(`  ⚠️  ${fname} (${result.action})`);
        continue;
      }
      // 内容が変わったときだけ書き込み(GitHub上の不要なdiff防止)
      if (result.html !== original) {
        fs.writeFileSync(filePath, result.html, 'utf-8');
        updated++;
        log.push(`  ✅ ${fname} (${result.action})`);
      } else {
        skipped++;
        log.push(`  ⏭️  ${fname} (既に最新)`);
      }
    } catch (e) {
      skipped++;
      log.push(`  ❌ ${fname} (エラー: ${e.message})`);
    }
  }
  console.log(`\n📌 個別アプリHTML へのファビコン挿入: ${updated}件更新, ${skipped}件スキップ, ${notFound}件未発見`);
  if (log.length > 0 && process.env.VERBOSE === '1') {
    log.forEach(l => console.log(l));
  } else if (log.length > 0) {
    // 件数が多いので最初の5件のみ表示
    log.slice(0, 5).forEach(l => console.log(l));
    if (log.length > 5) console.log(`  ... (他 ${log.length - 5} 件、VERBOSE=1 で全表示)`);
  }
}
