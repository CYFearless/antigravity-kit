// Obsidian Prism — Ch23 Prompt Enhancer 9 语种前端文案表（0 外部依赖，去 yue，非 CJK 0 汉字）
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const CLIENT_TEXT = Object.freeze({
    'zh-CN': Object.freeze({
      button: '优化',
      buttonTitle: '优化当前提示词',
      loading: '优化中...',
      cancel: '取消',
      panelTitle: '提示词优化预览',
      close: '关闭',
      tabOriginal: '原文',
      tabEnhanced: '优化结果',
      copy: '复制',
      copied: '已复制',
      edit: '编辑',
      doneEdit: '完成编辑',
      retry: '重试',
      replace: '替换',
      preview: '预览',
      restore: '还原',
      restoreTitle: '一键还原优化前的原始草稿',
      restored: '已还原原始草稿',
      restoreConflict: '草稿已被手动修改，已跳过自动还原以保护当前内容。',
      replaced: '已替换为优化结果',
      emptyInput: '请先输入提示词内容。',
      tooLong: '输入超过 10,000 字符上限，已跳过优化，原草稿已完整保留。',
      replaceConflict: '等待期间草稿已变更，已保留你的新草稿，请在预览中手动替换或复制。',
      bridgeOffline: '提示词优化服务未连接，请检查配置。',
      failed: '优化失败，请稍后重试。',
      cancelled: '已取消优化。',
      tokenWarning: '检测到关键路径、链接或代码标识可能被改写，请在预览中确认后再替换。',
      langWarning: '检测到输出语言与原文不一致，请在预览中确认后再替换。',
      charCount: '字符',
    }),
    'zh-TW': Object.freeze({
      button: '優化',
      buttonTitle: '優化目前提示詞',
      loading: '優化中...',
      cancel: '取消',
      panelTitle: '提示詞優化預覽',
      close: '關閉',
      tabOriginal: '原文',
      tabEnhanced: '優化結果',
      copy: '複製',
      copied: '已複製',
      edit: '編輯',
      doneEdit: '完成編輯',
      retry: '重試',
      replace: '替換',
      preview: '預覽',
      restore: '還原',
      restoreTitle: '一鍵還原優化前的原始草稿',
      restored: '已還原原始草稿',
      restoreConflict: '草稿已被手動修改，已略過自動還原以保護目前內容。',
      replaced: '已替換為優化結果',
      emptyInput: '請先輸入提示詞內容。',
      tooLong: '輸入超過 10,000 字元上限，已略過優化，原草稿已完整保留。',
      replaceConflict: '等待期間草稿已變更，已保留你的新草稿，請在預覽中手動替換或複製。',
      bridgeOffline: '提示詞優化服務未連線，請檢查設定。',
      failed: '優化失敗，請稍後重試。',
      cancelled: '已取消優化。',
      tokenWarning: '偵測到關鍵路徑、連結或程式碼識別字可能被改寫，請在預覽中確認後再替換。',
      langWarning: '偵測到輸出語言與原文不一致，請在預覽中確認後再替換。',
      charCount: '字元',
    }),
    en: Object.freeze({
      button: 'Enhance',
      buttonTitle: 'Enhance current prompt',
      loading: 'Enhancing...',
      cancel: 'Cancel',
      panelTitle: 'Prompt Enhancement Preview',
      close: 'Close',
      tabOriginal: 'Original',
      tabEnhanced: 'Enhanced',
      copy: 'Copy',
      copied: 'Copied',
      edit: 'Edit',
      doneEdit: 'Done',
      retry: 'Retry',
      replace: 'Replace',
      preview: 'Preview',
      restore: 'Restore',
      restoreTitle: 'Restore original draft with one click',
      restored: 'Original draft restored',
      restoreConflict: 'Draft was edited manually; auto-restore skipped to keep your changes.',
      replaced: 'Replaced with enhanced prompt',
      emptyInput: 'Enter a prompt first.',
      tooLong: 'Input exceeds 10,000 characters. Enhancement skipped; your original draft is preserved intact.',
      replaceConflict: 'Draft changed while waiting. Your new draft is preserved; replace or copy from preview.',
      bridgeOffline: 'Prompt enhancer service is offline. Please check configuration.',
      failed: 'Enhancement failed. Please try again.',
      cancelled: 'Enhancement cancelled.',
      tokenWarning: 'Protected paths, URLs, or identifiers may have changed. Review in preview before replacing.',
      langWarning: 'Output language differs from original prompt. Review in preview before replacing.',
      charCount: 'chars',
    }),
    ja: Object.freeze({
      button: '最適化',
      buttonTitle: '現在のプロンプトを最適化',
      loading: '最適化中...',
      cancel: 'キャンセル',
      panelTitle: 'プロンプト最適化プレビュー',
      close: '閉じる',
      tabOriginal: '原文',
      tabEnhanced: '最適化結果',
      copy: 'コピー',
      copied: 'コピーしました',
      edit: '編集',
      doneEdit: '編集完了',
      retry: '再試行',
      replace: '置換',
      preview: 'プレビュー',
      restore: '元に戻す',
      restoreTitle: '最適化前の下書きをワンクリックで復元',
      restored: '元の下書きを復元しました',
      restoreConflict: '下書きが手動で変更されたため、保護のため自動復元をスキップしました。',
      replaced: '最適化結果に置換しました',
      emptyInput: '先にプロンプトを入力してください。',
      tooLong: '入力が 10,000 文字の上限を超えています。最適化を中止し、元の下書きをそのまま保持しました。',
      replaceConflict: '待機中に下書きが変更されました。新しい下書きを保持したため、プレビューから置換またはコピーしてください。',
      bridgeOffline: '最適化サービスに接続できません。設定を確認してください。',
      failed: '最適化に失敗しました。もう一度お試しください。',
      cancelled: '最適化をキャンセルしました。',
      tokenWarning: 'パス・URL・識別子などの重要トークンが変更された可能性があります。プレビューで確認してから置換してください。',
      langWarning: '出力言語が原文と異なる可能性があります。プレビューで確認してから置換してください。',
      charCount: '文字',
    }),
    ko: Object.freeze({
      button: '개선',
      buttonTitle: '현재 프롬프트 개선',
      loading: '개선 중...',
      cancel: '취소',
      panelTitle: '프롬프트 개선 미리보기',
      close: '닫기',
      tabOriginal: '원본',
      tabEnhanced: '개선 결과',
      copy: '복사',
      copied: '복사됨',
      edit: '편집',
      doneEdit: '편집 완료',
      retry: '다시 시도',
      replace: '교체',
      preview: '미리보기',
      restore: '복원',
      restoreTitle: '한 번의 클릭으로 원래 초안 복원',
      restored: '원래 초안을 복원했습니다',
      restoreConflict: '초안이 수동으로 수정되어 현재 내용을 보호하기 위해 자동 복원을 건너뛰었습니다.',
      replaced: '개선된 프롬프트로 교체했습니다',
      emptyInput: '먼저 프롬프트를 입력해 주세요.',
      tooLong: '입력이 10,000자 제한을 초과했습니다. 개선을 건너뛰고 원래 초안을 그대로 보존했습니다.',
      replaceConflict: '대기 중 초안이 변경되었습니다. 새 초안을 유지했으니 미리보기에서 직접 교체하거나 복사하세요.',
      bridgeOffline: '프롬프트 개선 서비스가 오프라인입니다. 설정을 확인해 주세요.',
      failed: '개선에 실패했습니다. 다시 시도해 주세요.',
      cancelled: '개선이 취소되었습니다.',
      tokenWarning: '경로, URL 또는 식별자가 변경되었을 수 있습니다. 미리보기에서 확인한 뒤 교체하세요.',
      langWarning: '출력 언어가 원문과 다를 수 있습니다. 미리보기에서 확인한 뒤 교체하세요.',
      charCount: '자',
    }),
    es: Object.freeze({
      button: 'Mejorar',
      buttonTitle: 'Mejorar el prompt actual',
      loading: 'Mejorando...',
      cancel: 'Cancelar',
      panelTitle: 'Vista previa de mejora del prompt',
      close: 'Cerrar',
      tabOriginal: 'Original',
      tabEnhanced: 'Mejorado',
      copy: 'Copiar',
      copied: 'Copiado',
      edit: 'Editar',
      doneEdit: 'Listo',
      retry: 'Reintentar',
      replace: 'Reemplazar',
      preview: 'Vista previa',
      restore: 'Restaurar',
      restoreTitle: 'Restaurar el borrador original en un clic',
      restored: 'Borrador original restaurado',
      restoreConflict: 'El borrador fue editado manualmente; se omitio la restauracion automatica para proteger tus cambios.',
      replaced: 'Reemplazado con el resultado mejorado',
      emptyInput: 'Escribe un prompt primero.',
      tooLong: 'La entrada supera el limite de 10,000 caracteres. Se omitio la mejora y tu borrador original sigue intacto.',
      replaceConflict: 'El borrador cambio durante la espera. Tu nuevo borrador se conserva; reemplaza o copia desde la vista previa.',
      bridgeOffline: 'El servicio de mejora no esta disponible. Revisa la configuracion.',
      failed: 'No se pudo mejorar el prompt. Intentalo de nuevo.',
      cancelled: 'Mejora cancelada.',
      tokenWarning: 'Pueden haber cambiado rutas, URLs o identificadores protegidos. Revisa la vista previa antes de reemplazar.',
      langWarning: 'El idioma de salida difiere del original. Revisa la vista previa antes de reemplazar.',
      charCount: 'caracteres',
    }),
    fr: Object.freeze({
      button: 'Ameliorer',
      buttonTitle: 'Ameliorer le prompt actuel',
      loading: 'Amelioration...',
      cancel: 'Annuler',
      panelTitle: 'Apercu du prompt ameliore',
      close: 'Fermer',
      tabOriginal: 'Original',
      tabEnhanced: 'Ameliore',
      copy: 'Copier',
      copied: 'Copie',
      edit: 'Modifier',
      doneEdit: 'Terminer',
      retry: 'Reessayer',
      replace: 'Remplacer',
      preview: 'Apercu',
      restore: 'Restaurer',
      restoreTitle: 'Restaurer le brouillon original en un clic',
      restored: 'Brouillon original restaure',
      restoreConflict: 'Le brouillon a ete modifie manuellement ; la restauration automatique a ete ignoree pour proteger votre texte.',
      replaced: 'Remplace par le prompt ameliore',
      emptyInput: 'Veuillez saisir un prompt d abord.',
      tooLong: 'La saisie depasse la limite de 10,000 caracteres. Amelioration ignoree ; votre brouillon original est integralement conserve.',
      replaceConflict: 'Le brouillon a change pendant l attente. Votre nouveau brouillon est conserve ; remplacez ou copiez depuis l apercu.',
      bridgeOffline: 'Le service d amelioration est hors ligne. Verifiez la configuration.',
      failed: 'Echec de l amelioration. Veuillez reessayer.',
      cancelled: 'Amelioration annulee.',
      tokenWarning: 'Des chemins, URLs ou identifiants proteges ont peut-etre change. Verifiez dans l apercu avant de remplacer.',
      langWarning: 'La langue de sortie differe de l original. Verifiez dans l apercu avant de remplacer.',
      charCount: 'caracteres',
    }),
    de: Object.freeze({
      button: 'Optimieren',
      buttonTitle: 'Aktuellen Prompt optimieren',
      loading: 'Optimiere...',
      cancel: 'Abbrechen',
      panelTitle: 'Vorschau der Prompt-Optimierung',
      close: 'Schliessen',
      tabOriginal: 'Original',
      tabEnhanced: 'Optimiert',
      copy: 'Kopieren',
      copied: 'Kopiert',
      edit: 'Bearbeiten',
      doneEdit: 'Fertig',
      retry: 'Erneut versuchen',
      replace: 'Ersetzen',
      preview: 'Vorschau',
      restore: 'Wiederherstellen',
      restoreTitle: 'Urspruenglichen Entwurf mit einem Klick wiederherstellen',
      restored: 'Urspruenglicher Entwurf wiederhergestellt',
      restoreConflict: 'Der Entwurf wurde manuell geaendert; automatische Wiederherstellung zum Schutz uebersprungen.',
      replaced: 'Durch optimierten Prompt ersetzt',
      emptyInput: 'Bitte zuerst einen Prompt eingeben.',
      tooLong: 'Die Eingabe ueberschreitet das Limit von 10,000 Zeichen. Optimierung uebersprungen; dein urspruenglicher Entwurf bleibt vollstaendig erhalten.',
      replaceConflict: 'Der Entwurf wurde waehrend des Wartens geaendert. Dein neuer Entwurf bleibt erhalten; bitte in der Vorschau ersetzen oder kopieren.',
      bridgeOffline: 'Prompt-Optimierungsdienst ist offline. Bitte Konfiguration pruefen.',
      failed: 'Optimierung fehlgeschlagen. Bitte erneut versuchen.',
      cancelled: 'Optimierung abgebrochen.',
      tokenWarning: 'Geschuetzte Pfade, URLs oder Bezeichner wurden moeglicherweise geaendert. Bitte vor dem Ersetzen in der Vorschau pruefen.',
      langWarning: 'Die Ausgabesprache weicht vom Original ab. Bitte vor dem Ersetzen in der Vorschau pruefen.',
      charCount: 'Zeichen',
    }),
    tr: Object.freeze({
      button: 'Iyilestir',
      buttonTitle: 'Mevcut istemi iyilestir',
      loading: 'Iyilestiriliyor...',
      cancel: 'Iptal',
      panelTitle: 'Istem Iyilestirme Onizlemesi',
      close: 'Kapat',
      tabOriginal: 'Orijinal',
      tabEnhanced: 'Iyilestirilmis',
      copy: 'Kopyala',
      copied: 'Kopyalandi',
      edit: 'Duzenle',
      doneEdit: 'Tamam',
      retry: 'Tekrar Dene',
      replace: 'Degistir',
      preview: 'Onizle',
      restore: 'Geri Al',
      restoreTitle: 'Tek tikla orijinal taslagi geri yukle',
      restored: 'Orijinal taslak geri yuklendi',
      restoreConflict: 'Taslak manuel olarak degistirildi; mevcut icerigi korumak icin otomatik geri yukleme atlandi.',
      replaced: 'Iyilestirilmis istemle degistirildi',
      emptyInput: 'Lutfen once bir istem girin.',
      tooLong: 'Girdi 10,000 karakter sinirini asiyor. Iyilestirme atlandi; orijinal taslaginiz eksiksiz olarak korundu.',
      replaceConflict: 'Beklerken taslak degisti. Yeni taslaginiz korundu; onizlemeden manuel olarak degistirin veya kopyalayin.',
      bridgeOffline: 'Istem iyilestirme hizmeti cevrimdisi. Lutfen yapilandirmayi kontrol edin.',
      failed: 'Iyilestirme basarisiz oldu. Lutfen tekrar deneyin.',
      cancelled: 'Iyilestirme iptal edildi.',
      tokenWarning: 'Korunan yollar, URL ler veya tanimlayicilar degismis olabilir. Degistirmeden once onizlemeden kontrol edin.',
      langWarning: 'Cikti dili orijinal metinden farkli gorunuyor. Degistirmeden once onizlemeden kontrol edin.',
      charCount: 'karakter',
    }),
  });

  function normalizeLocaleTag(raw) {
    const s = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    if (!s || s === 'auto') return '';
    if (s === 'yue' || s.startsWith('yue-') || s === 'zh-yue' || s.startsWith('zh-yue-') || s.includes('cantonese')) {
      return 'zh-CN';
    }
    if (/^zh-(?:tw|hk|mo|hant)(?:\b|-)/.test(s) || s === 'tw' || s === 'hant') return 'zh-TW';
    if (/^zh(?:\b|-)/.test(s) || s === 'chinese') return 'zh-CN';
    if (/^(?:ja|jp)(?:\b|-)/.test(s) || s === 'japanese') return 'ja';
    if (/^(?:ko|kr)(?:\b|-)/.test(s) || s === 'korean') return 'ko';
    if (/^es(?:\b|-)/.test(s) || s === 'spanish') return 'es';
    if (/^fr(?:\b|-)/.test(s) || s === 'french') return 'fr';
    if (/^de(?:\b|-)/.test(s) || s === 'german') return 'de';
    if (/^tr(?:\b|-)/.test(s) || s === 'turkish' || s === 'turkce' || s === 't\u00fcrk\u00e7e') return 'tr';
    if (/^en(?:\b|-)/.test(s) || s === 'english') return 'en';
    return '';
  }

  function resolveLocale(raw, fallbackDoc) {
    const direct = normalizeLocaleTag(raw);
    if (direct) return direct;
    try {
      const doc = fallbackDoc || (typeof document !== 'undefined' ? document : null);
      const de = doc && doc.documentElement;
      if (de && typeof de.getAttribute === 'function') {
        const l1 = normalizeLocaleTag(de.getAttribute('data-ag-cs-lang'));
        if (l1) return l1;
        const l2 = normalizeLocaleTag(de.getAttribute('data-ag-prism-lang'));
        if (l2) return l2;
        const l3 = normalizeLocaleTag(de.getAttribute('lang'));
        if (l3) return l3;
      }
      const nav = G && 'navigator' in G ? G.navigator : typeof navigator !== 'undefined' ? navigator : null;
      const navLang = normalizeLocaleTag(nav && nav.language);
      if (navLang) return navLang;
    } catch {}
    return 'en';
  }

  function getClientText(locale, fallbackDoc) {
    const resolved = resolveLocale(locale, fallbackDoc);
    return CLIENT_TEXT[resolved] || CLIENT_TEXT.en;
  }

  const api = Object.freeze({ resolveLocale, getClientText, CLIENT_TEXT });
  G.__agPrismPromptEnhancerI18n = api;
  if (typeof window !== 'undefined' && window && window !== G) {
    window.__agPrismPromptEnhancerI18n = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
