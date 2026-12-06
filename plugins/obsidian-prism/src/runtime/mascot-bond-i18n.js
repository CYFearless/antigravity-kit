// Mascot Bond & Interaction Codex 9-language locale pack (0 HTML-sinks, 0 yue, 0 forbidden terms)
(function (root, factory) {
  const api = factory();
  if (root && typeof root === 'object') root.__agPrismMascotBondI18n = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agPrismMascotBondI18n = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const LOCALES = Object.freeze(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr']);
  const LOCALE_INDEX = Object.freeze(Object.fromEntries(LOCALES.map((l, i) => [l, i])));

  // Columns strictly match LOCALES: [zh-CN, zh-TW, en, ja, ko, es, fr, de, tr]
  const TABLE = Object.freeze({
    mascotCodexBtn: ['羁绊图鉴', '羈絆圖鑑', 'Bond Codex', '絆図鑑', '유대 도감', 'Códice', 'Codex', 'Kodex', 'Bağ Kodeksi'],
    mascotCodexTitle: ['桌宠羁绊与图鉴', '桌寵羈絆與圖鑑', 'Mascot Bond & Codex', 'マスコット絆図鑑', '마스코트 유대 도감', 'Vínculo y códice', 'Lien et codex', 'Bindung & Kodex', 'Maskot Bağı ve Kodeks'],
    mascotCodexClose: ['关闭', '關閉', 'Close', '閉じる', '닫기', 'Cerrar', 'Fermer', 'Schließen', 'Kapat'],
    mascotCodexBack: ['返回舞台', '返回舞台', 'Back to Stage', 'ステージへ戻る', '무대로', 'Volver al escenario', 'Retour scène', 'Zurück zur Bühne', 'Sahneye dön'],
    mascotCodexHint: [
      '在聊天输入框与桌宠互动即可累积羁绊经验并点亮图鉴；点击上方宠物卡片可筛选专属条目',
      '在聊天輸入框與桌寵互動即可累積羈絆經驗並點亮圖鑑；點擊上方寵物卡片可篩選專屬條目',
      'Interact with mascots on the composer to earn bond XP and unlock entries; click a pet card to filter.',
      '入力欄のマスコットと触れ合うと絆XPが貯まり図鑑が解放されます。ペットカードで絞り込みできます。',
      '입력창에서 마스코트와 교감해 유대 XP를 쌓고 도감을 해금하세요. 펫 카드로 필터링할 수 있습니다.',
      'Interactúa con las mascotas en el editor para ganar XP y desbloquear entradas; pulsa una tarjeta para filtrar.',
      'Interagissez avec les mascottes sur la zone de saisie pour gagner de l’XP ; cliquez sur une carte pour filtrer.',
      'Interagiere über dem Eingabefeld mit Maskottchen für Bindungs-XP; klicke auf eine Karte zum Filtern.',
      'Bağ XP kazanmak ve kayıtları açmak için yazma alanında maskotlarla etkileşin; filtrelemek için karta tıklayın.',
    ],
    mascotCodexAllPets: ['全部宠物', '全部寵物', 'All Pets', 'すべて', '전체 펫', 'Todas', 'Toutes', 'Alle', 'Tümü'],
    mascotCodexCatDirect: ['直接互动', '直接互動', 'Direct Touch', '直接ふれあい', '직접 교감', 'Interacción', 'Direct', 'Direkt', 'Doğrudan'],
    mascotCodexCatWorkflow: ['输入与指令', '輸入與指令', 'Typing & Commands', '入力・コマンド', '입력·명령', 'Escritura y comandos', 'Saisie & commandes', 'Eingabe & Befehle', 'Yazım ve Komutlar'],
    mascotCodexCatEcosystem: ['任务与协作', '任務與協作', 'Tasks & Collabs', 'タスク・連携', '작업·협동', 'Tareas y equipo', 'Tâches & duo', 'Aufgaben & Team', 'Görev ve İşbirliği'],
    mascotCodexMax: ['MAX', 'MAX', 'MAX', 'MAX', 'MAX', 'MAX', 'MAX', 'MAX', 'MAX'],
    mascotCodexSecret: ['隐藏彩蛋', '隱藏彩蛋', 'Secret', 'シークレット', '비밀', 'Secreto', 'Secret', 'Geheim', 'Gizli'],
    mascotSpeciesCrab: ['Claude 蟹', 'Claude 蟹', 'Claude Crab', 'Claude カニ', 'Claude 크랩', 'Cangrejo Claude', 'Crabe Claude', 'Claude-Krabbe', 'Claude Yengeci'],
    mascotSpeciesCat: ['Gemini 猫', 'Gemini 貓', 'Gemini Cat', 'Gemini ネコ', 'Gemini 캣', 'Gato Gemini', 'Chat Gemini', 'Gemini-Katze', 'Gemini Kedisi'],
    mascotSpeciesDragon: ['GPT 白龙', 'GPT 白龍', 'GPT Dragon', 'GPT 白龍', 'GPT 드래곤', 'Dragón GPT', 'Dragon GPT', 'GPT-Drache', 'GPT Ejderi'],
    mascotSpeciesWhale: ['DeepSeek 蓝鲸', 'DeepSeek 藍鯨', 'DeepSeek Whale', 'DeepSeek クジラ', 'DeepSeek 고래', 'Ballena DeepSeek', 'Baleine DeepSeek', 'DeepSeek-Wal', 'DeepSeek Balinası'],
    mascotBondLv1: ['初识', '初識', 'Acquainted', '顔なじみ', '첫 만남', 'Conocidos', 'Rencontre', 'Bekannt', 'Tanışık'],
    mascotBondLv2: ['熟络', '熟絡', 'Friendly', '仲良し', '친근', 'Cercanos', 'Complices', 'Vertraut', 'Arkadaş'],
    mascotBondLv3: ['默契', '默契', 'In Sync', '息ぴったり', '찰떡궁합', 'En sintonía', 'En phase', 'Eingespielt', 'Uyumlu'],
    mascotBondLv4: ['挚友', '摯友', 'Besties', '親友', '절친', 'Inseparables', 'Inséparables', 'Beste Freunde', 'Dost'],
    mascotBondLv5: ['灵魂羁绊', '靈魂羈絆', 'Soulbound', '魂の絆', '영혼의 유대', 'Vínculo astral', 'Âmes liées', 'Seelenband', 'Ruh Bağı'],
    mc_poke_t: ['轻戳回应', '輕戳回應', 'Gentle Poke', 'つつき反応', '가볍게 톡', 'Toque suave', 'Petit coup', 'Sanftes Antippen', 'Hafif Dokunuş'],
    mc_poke_h: [
      '点击任意桌宠即可触发专属反应',
      '點擊任意桌寵即可觸發專屬反應',
      'Click any mascot on the composer stage',
      'マスコットをクリックして反応を見る',
      '무대 위 마스코트를 클릭하세요',
      'Haz clic en cualquier mascota',
      'Cliquez sur une mascotte',
      'Klicke auf ein Maskottchen',
      'Herhangi bir maskota tıklayın',
    ],
    mc_pet_t: ['连环抚摸', '連環撫摸', 'Cozy Petting', 'なでなで', '쓰다듬기', 'Mimos', 'Caresses', 'Streicheln', 'Okşama'],
    mc_pet_h: [
      '鼠标在桌宠身上来回轻扫触发开心呼噜',
      '滑鼠在桌寵身上來回輕掃觸發開心呼嚕',
      'Move cursor back and forth over a mascot',
      'マスコットの上でカーソルを往復させる',
      '마스코트 위에서 커서를 좌우로 움직이세요',
      'Mueve el cursor sobre una mascota',
      'Passez le curseur d’avant en arrière',
      'Fahre mit der Maus hin und her',
      'İmleci maskotun üzerinde gezdirin',
    ],
    mc_feed_donut_t: ['甜甜圈加餐', '甜甜圈加餐', 'Donut Treat', 'ドーナツ差し入れ', '도넛 간식', 'Dona dulce', 'Pause donut', 'Donut-Snack', 'Donut İkramı'],
    mc_feed_donut_h: [
      '通过投喂互动或斜杠指令喂它吃甜甜圈',
      '透過投餵互動或斜線指令餵牠吃甜甜圈',
      'Feed a donut via /donut or treat action',
      '/donut やおやつ操作でドーナツをあげる',
      '/donut 또는 간식 상호작용으로 도넛 주기',
      'Dale una dona con /donut o interacción',
      'Offrez un donut via /donut ou interaction',
      'Gib einen Donut per /donut oder Aktion',
      '/donut veya ikramla donut verin',
    ],
    mc_feed_coffee_t: ['热咖啡续命', '熱咖啡續命', 'Coffee Break', 'ホットコーヒー', '커피 타임', 'Café caliente', 'Pause café', 'Kaffeepause', 'Kahve Molası'],
    mc_feed_coffee_h: [
      '通过 /coffee 或咖啡互动为桌宠端上热咖啡',
      '透過 /coffee 或咖啡互動為桌寵端上熱咖啡',
      'Serve coffee via /coffee or drink action',
      '/coffee やドリンク操作でコーヒーを渡す',
      '/coffee 또는 음료 상호작용으로 커피 주기',
      'Sirve café con /coffee o interacción',
      'Servez un café via /coffee ou interaction',
      'Serviere Kaffee per /coffee oder Aktion',
      '/coffee veya içecek eylemiyle kahve verin',
    ],
    mc_sleep_wake_t: ['唤醒打盹', '喚醒打盹', 'Sleepy Wake', 'お昼寝起こし', '졸음 깨우기', 'Despertar', 'Réveil doux', 'Sanft wecken', 'Uykudan Uyandır'],
    mc_sleep_wake_h: [
      '点击正在打盹闭眼的桌宠将它叫醒',
      '點擊正在打盹閉眼的桌寵將牠叫醒',
      'Click a dozing mascot to wake it up',
      '居眠り中のマスコットをクリックして起こす',
      '졸고 있는 마스코트를 클릭해 깨우세요',
      'Pulsa una mascota dormida para despertarla',
      'Cliquez sur une mascotte assoupie',
      'Klicke ein dösendes Maskottchen an',
      'Uyuklayan bir maskota tıklayıp uyandırın',
    ],
    mc_tower_stack_t: ['叠叠乐高塔', '疊疊樂高塔', 'Mascot Tower', 'おんぶタワー', '마스코트 탑', 'Torre de amigos', 'Tour empilée', 'Maskottchen-Turm', 'Maskot Kulesi'],
    mc_tower_stack_h: [
      '拖拽一只桌宠落到另一只头顶叠罗汉',
      '拖曳一隻桌寵落到另一隻頭頂疊羅漢',
      'Drag one mascot onto another to stack',
      '別のマスコットの上にドラッグして重ねる',
      '한 마스코트를 다른 마스코트 위에 올리세요',
      'Arrastra una mascota sobre otra para apilar',
      'Glissez une mascotte sur une autre',
      'Ziehe ein Maskottchen auf ein anderes',
      'Bir maskotu diğerinin üstüne sürükleyin',
    ],
    mc_toss_angry_t: ['连续抛飞', '連續拋飛', 'Dizzy Fling', '連続ジャグリング', '연속 던지기', 'Lanzamiento', 'Lancer en série', 'Mehrfachwurf', 'Üst Üste Fırlat'],
    mc_toss_angry_h: [
      '短时间内连续甩抛同一只桌宠 3 次以上',
      '短時間內連續甩拋同一隻桌寵 3 次以上',
      'Fling the same mascot 3+ times in a row',
      '同じマスコットを連続 3 回以上投げる',
      '같은 마스코트를 연속 3회 이상 던지세요',
      'Lanza la misma mascota 3+ veces seguidas',
      'Lancez la même mascotte 3+ fois de suite',
      'Wirf dasselbe Maskottchen 3+ Mal',
      'Aynı maskotu art arda 3+ kez fırlatın',
    ],
    mc_chroma_cat_t: ['七彩星虹猫', '七彩星虹貓', 'Chroma Resonance', '虹色レゾナンス', '크로마 캣', 'Resonancia croma', 'Résonance chroma', 'Chroma-Resonanz', 'Kroma Kedisi'],
    mc_chroma_cat_h: [
      '快速双击 Gemini 猫切换七彩幻光共振',
      '快速雙擊 Gemini 貓切換七彩幻光共振',
      'Double-click Gemini Cat to toggle Chroma Resonance',
      'Gemini ネコを素早くダブルクリックする',
      'Gemini 캣을 빠르게 더블클릭하세요',
      'Haz doble clic rápido en Gato Gemini',
      'Double-cliquez vite sur Chat Gemini',
      'Doppelklicke schnell auf die Gemini-Katze',
      'Gemini Kedisine hızlıca çift tıklayın',
    ],
    mc_chroma_cat_clue: [
      '某只紫色猫咪身上似乎藏着彩虹秘密…',
      '某隻紫色貓咪身上似乎藏著彩虹秘密…',
      'A certain purple cat hides a prismatic secret…',
      '紫色のネコに虹色の秘密があるらしい…',
      '보라색 고양이에게 무지개 비밀이 숨어 있어요…',
      'Cierto gato púrpura esconde un secreto arcoíris…',
      'Un certain chat violet cache un secret prismatique…',
      'Eine violette Katze hütet ein Regenbogen-Geheimnis…',
      'Mor bir kedide gökkuşağı sırrı gizli gibi…',
    ],
    mc_typing_punct_t: ['标点共鸣', '標點共鳴', 'Punctuation Spark', '句読点リアクション', '문장부호 반응', 'Chispa puntual', 'Écho ponctué', 'Satzzeichen-Funke', 'Noktalama Tepkisi'],
    mc_typing_punct_h: [
      '在输入框敲下以 ? 或 ! 结尾的句子',
      '在輸入框敲下以 ? 或 ! 結尾的句子',
      'Type text ending with ? or ! in the composer',
      '末尾が ? や ! の文章を入力する',
      '입력창에 ? 또는 ! 로 끝나는 문장을 입력하세요',
      'Escribe una frase terminada en ? o !',
      'Saisissez une phrase finissant par ? ou !',
      'Tippe einen Satz mit ? oder ! am Ende',
      'Sonu ? veya ! ile biten bir metin yazın',
    ],
    mc_send_salute_t: ['发送致敬', '發送致敬', 'Send Salute', '送信敬礼', '전송 경례', 'Saludo de envío', 'Salut d’envoi', 'Sende-Salut', 'Gönderi Selamı'],
    mc_send_salute_h: [
      '发送消息时工作中的桌宠会向你敬礼欢送',
      '發送訊息時工作中的桌寵會向你敬禮歡送',
      'Send a prompt to make active mascots salute',
      'メッセージ送信時にマスコットが敬礼する',
      '메시지를 전송하면 마스코트가 경례합니다',
      'Envía un mensaje para que saluden',
      'Envoyez un message pour déclencher le salut',
      'Sende eine Nachricht für den Salut',
      'Maskotların selam vermesi için mesaj gönderin',
    ],
    mc_slash_theater_t: ['斜杠小剧场', '斜槓小劇場', 'Slash Theater', 'スラッシュ劇場', '슬래시 극장', 'Teatro slash', 'Théâtre slash', 'Slash-Theater', 'Eğik Çizgi Sahnesi'],
    mc_slash_theater_h: [
      '输入 /boost、/dance、/flip 等斜杠彩蛋指令',
      '輸入 /boost、/dance、/flip 等斜線彩蛋指令',
      'Trigger /boost, /dance, /flip or /coffee commands',
      '/boost や /dance などのコマンドを実行する',
      '/boost, /dance, /flip 같은 슬래시 명령 실행',
      'Ejecuta comandos como /boost, /dance o /flip',
      'Lancez des commandes comme /boost ou /dance',
      'Führe Befehle wie /boost oder /dance aus',
      '/boost, /dance veya /flip komutlarını çalıştırın',
    ],
    mc_camp_handoff_t: ['阵营交接', '陣營交接', 'Camp Handoff', '陣営交代', '진영 교대', 'Relevo de bando', 'Relais de camp', 'Lagerwechsel', 'Kamp Devri'],
    mc_camp_handoff_h: [
      '切换模型阵营、推理档位或子代理接力时触发',
      '切換模型陣營、推理檔位或子代理接力時觸發',
      'Switch model camp, reasoning effort, or agent',
      'モデルや推論レベル、エージェントを切り替える',
      '모델 진영이나 추론 강도, 에이전트를 전환하세요',
      'Cambia de modelo, esfuerzo o agente',
      'Changez de modèle, d’effort ou d’agent',
      'Wechsle Modell, Denkstufe oder Agent',
      'Model kampını, eforu veya ajanı değiştirin',
    ],
    mc_code_copied_t: ['代码复制欢呼', '代碼複製歡呼', 'Code Copied', 'コードコピー祝い', '코드 복사 축하', 'Código copiado', 'Code copié', 'Code kopiert', 'Kod Kopyalama'],
    mc_code_copied_h: [
      '复制回复中的代码块时桌宠会开心比心',
      '複製回覆中的代碼塊時桌寵會開心比心',
      'Copy a code block from any AI reply',
      '返信内のコードブロックをコピーする',
      '응답의 코드 블록을 복사하세요',
      'Copia un bloque de código de una respuesta',
      'Copiez un bloc de code d’une réponse',
      'Kopiere einen Codeblock aus einer Antwort',
      'Bir yanıttaki kod bloğunu kopyalayın',
    ],
    mc_ripple_gaze_t: ['波纹注视', '波紋注視', 'Ripple Gaze', '波紋ウォッチ', '물결 응시', 'Mirada al pulso', 'Regard d’onde', 'Wellenblick', 'Dalga Bakışı'],
    mc_ripple_gaze_h: [
      '点击首页或对话背景触发矩阵字符波纹',
      '點擊首頁或對話背景觸發矩陣字元波紋',
      'Click the background to trigger matrix ripple',
      '背景をクリックして文字波紋を発生させる',
      '배경을 클릭해 문자 물결을 일으키세요',
      'Haz clic en el fondo para lanzar ondas',
      'Cliquez sur le fond pour lancer une onde',
      'Klicke auf den Hintergrund für Matrixwellen',
      'Matris dalgası için arka plana tıklayın',
    ],
    mc_task_complete_t: ['任务凯旋', '任務凱旋', 'Task Triumph', 'タスク完了祝い', '작업 완료 축하', 'Tarea completada', 'Mission réussie', 'Aufgabe erfüllt', 'Görev Zaferi'],
    mc_task_complete_h: [
      '等待一次 AI 生成任务顺利完成',
      '等待一次 AI 生成任務順利完成',
      'Wait for an AI response stream to finish',
      'AI の応答生成が無事に完了するまで待つ',
      'AI 응답 생성이 완료될 때까지 기다리세요',
      'Espera a que termine una respuesta de IA',
      'Attendez la fin d’une réponse de l’IA',
      'Warte auf den Abschluss einer KI-Antwort',
      'Bir yapay zeka yanıtının bitmesini bekleyin',
    ],
    mc_files_changed_t: ['文件变更围观', '文件變更圍觀', 'File Watch', 'ファイル変更見守り', '파일 변경 구경', 'Cambio de archivo', 'Fichiers modifiés', 'Datei-Wache', 'Dosya Takibi'],
    mc_files_changed_h: [
      'AI 编辑或新建工作区文件时桌宠会探头围观',
      'AI 編輯或新建工作區文件時桌寵會探頭圍觀',
      'Let the agent modify or create workspace files',
      'エージェントがファイルを変更・作成すると反応',
      '에이전트가 작업 공간 파일을 수정할 때 반응합니다',
      'Deja que el agente edite archivos del proyecto',
      'Laissez l’agent modifier des fichiers du projet',
      'Lass den Agenten Projektdateien bearbeiten',
      'Ajanın çalışma alanı dosyalarını düzenlemesini izleyin',
    ],
    mc_drag_social_t: ['社交碰头', '社交碰頭', 'Buddy Bump', 'なかよし接触', '친구 마주침', 'Choque amistoso', 'Rencontre amicale', 'Freundes-Rempler', 'Arkadaş Teması'],
    mc_drag_social_h: [
      '拖动桌宠靠近同伴触发碰头或转身打招呼',
      '拖動桌寵靠近同伴觸發碰頭或轉身打招呼',
      'Drag mascots together to bump or greet',
      'マスコット同士を近づけて挨拶・ぶつかり反応',
      '마스코트를 동료 근처로 끌어 인사시키세요',
      'Acerca dos mascotas para que se saluden',
      'Rapprochez deux mascottes pour qu’elles se saluent',
      'Ziehe Maskottchen zusammen zum Grüßen',
      'Selamlaşmaları için maskotları yaklaştırın',
    ],
    mc_mini_crabs_t: ['迷你小蟹联动', '迷你小蟹聯動', 'Mini Crab Crew', 'ミニ蟹トリオ', '미니 크랩 콤비', 'Trío mini cangrejo', 'Équipe mini crabes', 'Mini-Krabben-Crew', 'Mini Yengeç Ekibi'],
    mc_mini_crabs_h: [
      '轻点角落里的迷你小蟹或触发小蟹巡游',
      '輕點角落裡的迷你小蟹或觸發小蟹巡遊',
      'Tap the mini crabs or trigger a mini crab ride',
      'ミニ蟹をタップするかミニ蟹行進を起こす',
      '미니 크랩을 탭하거나 행진을 발동하세요',
      'Toca los mini cangrejos o activa su paseo',
      'Touchez les mini crabes ou lancez leur parade',
      'Tippe Mini-Krabben an oder starte den Ritt',
      'Mini yengeçlere dokunun veya gezintiyi başlatın',
    ],
  });

  function normalizeLocale(lang) {
    const raw = typeof lang === 'string' ? lang.trim().toLowerCase().replace(/_/g, '-') : '';
    if (!raw || raw === 'auto') return 'en';
    if (raw === 'zh-tw' || raw === 'zh-hk' || raw === 'zh-mo' || raw === 'zh-hant' || raw.startsWith('zh-hant-')) return 'zh-TW';
    if (raw === 'zh' || raw === 'zh-cn' || raw === 'zh-hans' || raw.startsWith('zh-') || raw === 'yue' || raw.startsWith('yue-')) return 'zh-CN';
    if (raw === 'ja' || raw.startsWith('ja-')) return 'ja';
    if (raw === 'ko' || raw.startsWith('ko-')) return 'ko';
    if (raw === 'es' || raw.startsWith('es-')) return 'es';
    if (raw === 'fr' || raw.startsWith('fr-')) return 'fr';
    if (raw === 'de' || raw.startsWith('de-')) return 'de';
    if (raw === 'tr' || raw.startsWith('tr-') || raw === 'turkish' || raw === 'türkçe' || raw === 'turkce') return 'tr';
    return 'en';
  }

  function getStrings(lang) {
    const idx = LOCALE_INDEX[normalizeLocale(lang)] ?? 2;
    const out = {};
    for (const key of Object.keys(TABLE)) out[key] = TABLE[key][idx];
    return out;
  }

  function t(lang, key) {
    const row = TABLE[key];
    if (!row) return String(key || '');
    const idx = LOCALE_INDEX[normalizeLocale(lang)] ?? 2;
    return row[idx] !== undefined ? row[idx] : row[2];
  }

  return {
    LOCALES,
    TABLE,
    normalizeLocale,
    getStrings,
    t,
  };
});
