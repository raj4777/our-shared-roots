window.FIREBASE_CONFIG = window.FIREBASE_CONFIG || null;
window.OSR_APPCHECK = window.OSR_APPCHECK || { siteKey: '', enterprise: false };

import { applyHostingAuthDomain } from './firebase-config.js';
import { encodeKinshipPattern, formatMarathiKinshipSentence, formatMarathiKinshipLabel, formatMarathiSelfLabel, ageRelationFromBirthParts, EXTENDED_RELATIVE_MR } from './kinship-mr.js';
import { applyAutoMarathiNames, applyAutoMarathiNamesToPeople, applyMrSurnameRules, collectNameSearchTexts, commitMrField, commitMrFieldsFromForm, compactMrAuto, setMrAutoFlag, MR_NAME_PAIRS, displayNickname, formatDisplayName, formatDisplayNameWithMaiden, mergeMarathiNameFields, transliterateToMr } from './names-mr.js';
import { DEFAULT_EDIT_SECTIONS_OPEN, EDIT_SECTIONS, PREFIX_SUGGESTIONS, SUFFIX_SUGGESTIONS, WIZARD_STEPS, canSaveWizard, nameWithPrefix, prefixLabel, titlesSummary, completeStep, createWizardState, impliedLivingForRelation, impliedSexForRelation, livingLabel as wzLivingLabel, normalizeSectionOpenMap, reopenStep, sectionSummary, sexLabel as wzSexLabel, stepIsFilled, visibleSteps, wizardIsDirty, wizardStepSummary, wt } from './edit-wizard.js';
import { fetchGoogleMrSuggestions, googleMrStatusMessage } from './names-mr-google.js';
import { computeAccessListsFromPermissions, frozenAccessListsFromMainDoc, reconcilePermissionsWithMainDoc, describeAclReport, nextArchiveRevision } from './acl-core.js';
import { createEditLockManager } from './edit-locks.js';
import { createPersonPicker } from './person-picker.js';
import { createShareStore, filterPeopleForShare, birthYearOfPerson, readShareTokenFromUrl, readShareFocusFromUrl, stripShareTokenFromUrl, guestStateFromDoc, buildGuestDocFields, publishGuestViewWithFocus, GUEST_TOKEN_STORAGE_KEY, SHARE_FOCUS_STORAGE_KEY, GUEST_BANNER_TEXT, SUGGESTION_FIELDS, currentValueForField, buildSuggestion, validateSuggestion, isWellFormedToken, isWellFormedPersonId, resolveShareFocusPersonId, resolveViewPersonId, applyNamePrefill, suggestionRelationLabel } from './share-core.js';
import { recordShareVisit } from './access-log-core.js';
import { configureSaveCore, LOG_CHECKPOINT_LIMIT, OFFLINE_SAVE_MESSAGE, appendChangeLogEntry, applyDomainDiffToSnap, assignLogCheckpoints, clearAppErrorLog, compactChangeLogEvents, computeDomainDiff, deepClone, describeLogStorage, describeMainStorage, entryIsRevertible, escapeHtml, extractEmbeddedLog, formatFirestoreError, formatStorageKb, generateId, getArchiveDocPath, getArchiveId, getArchiveLogDocPath, getArchiveLogId, getEntryDiff, getOsConfig, isOfflineWriteError, isOwnEchoSnapshot, jsonFitsInDoc, loadAppErrorLog, logStateFromLogDoc, mergeLogStates, openFirestoreDatabase, paintStorageRow, reconstructStateBeforeEntry, recordAppError, rememberOwnStamp, reservedSizeForFields, trimChangeLogToFit, writeArchiveAndLog } from './save-core.js';

    import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
    import {
      getAuth,
      onAuthStateChanged,
      setPersistence,
      browserLocalPersistence,
      browserSessionPersistence,
      GoogleAuthProvider,
      signInWithPopup,
      signInWithRedirect,
      getRedirectResult,
      signOut,
      signInAnonymously,
      linkWithPopup,
      signInWithCredential
    } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
    import {
      getFirestore,
      initializeFirestore,
      persistentLocalCache,
      persistentMultipleTabManager,
      memoryLocalCache,
      doc,
      getDoc,
      setDoc,
      onSnapshot,
      runTransaction,
      collection,
      deleteDoc,
      serverTimestamp,
      Timestamp,
      addDoc,
      updateDoc,
      writeBatch,
      getDocs,
      query,
      orderBy,
      limit,
    } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
    import { getStorage, ref, uploadBytes, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-storage.js";
    import { initializeAppCheck, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app-check.js";

    configureSaveCore({ getDb: () => db, getFirebaseUser: () => firebaseUser });

    // Share-link visitors (guest view) and suggested changes (src/share-core.js).
    // guestSession.active: the page shows the redacted guest copy, read-only.
    let guestSession = { active: false, token: '', status: '' };
    let shareStore = createShareStore(() => db, { doc, getDoc, setDoc, deleteDoc, updateDoc, writeBatch, collection, addDoc, getDocs, query, orderBy, limit, serverTimestamp }, { treeId: getArchiveId });
    let sessionShareFocusId = '';
    function persistShareFocus(id) {
      sessionShareFocusId = isWellFormedPersonId(id) ? id : '';
      try {
        if (sessionShareFocusId) sessionStorage.setItem(SHARE_FOCUS_STORAGE_KEY, sessionShareFocusId);
        else sessionStorage.removeItem(SHARE_FOCUS_STORAGE_KEY);
      } catch (e) {}
      return sessionShareFocusId;
    }
    // Precedence for the opening person: explicit p= in the URL, then the
    // per-link id served in the guest document (shareFocusPersonId), then the
    // tree's default root. shareLinks is Super Admin get-only, so guests read
    // the stored id from the guest doc when a messenger has stripped p=.
    // After t= is stripped, p= (if still present) stays in the address bar and
    // in sessionStorage so a reload still centers correctly.
    function captureShareFocusFromUrl(href) {
      const url = href || (typeof location !== 'undefined' ? location.href : '');
      const fromUrl = readShareFocusFromUrl(url);
      const hasToken = Boolean(readShareTokenFromUrl(url));
      if (fromUrl) return persistShareFocus(fromUrl);
      if (hasToken) return persistShareFocus('');
      try {
        const saved = sessionStorage.getItem(SHARE_FOCUS_STORAGE_KEY) || '';
        return persistShareFocus(isWellFormedPersonId(saved) ? saved : '');
      } catch (e) { return persistShareFocus(''); }
    }
    function viewRootPersonId(fallbackId) {
      const fallback = fallbackId || (appState.centralPersonId && appState.persons[appState.centralPersonId] ? appState.centralPersonId : (Object.keys(appState.persons || {})[0] || null));
      return resolveViewPersonId(appState.persons, sessionShareFocusId, appState.shareFocusPersonId, fallback);
    }
    captureShareFocusFromUrl();
    function pendingGuestToken() {
      captureShareFocusFromUrl();
      const fromUrl = readShareTokenFromUrl(location.href);
      if (fromUrl) {
        try { localStorage.setItem(GUEST_TOKEN_STORAGE_KEY, fromUrl); } catch (e) {}
        // Keep the token out of the address bar (screenshots, shared tabs). p= stays.
        try { history.replaceState(null, '', stripShareTokenFromUrl(location.href)); } catch (e) {}
        return fromUrl;
      }
      try {
        const saved = localStorage.getItem(GUEST_TOKEN_STORAGE_KEY) || '';
        return isWellFormedToken(saved) ? saved : '';
      } catch (e) { return ''; }
    }
    function forgetGuestToken() {
      try { localStorage.removeItem(GUEST_TOKEN_STORAGE_KEY); } catch (e) {}
    }

    function getSiteTitle() {
      const t = String(getOsConfig().siteTitle || 'Family Tree').trim();
      return t || 'Family Tree';
    }
    function getInviterDisplayName() {
      const named = String((sessionAuth && sessionAuth.displayName) || '').trim();
      if (named) return named;
      const email = getActiveUserEmail();
      if (email && email.includes('@')) {
        const local = email.split('@')[0].trim();
        if (local) return local;
      }
      return 'A family member';
    }
    function getConfiguredSuperAdminEmail() {
      return String(getOsConfig().superAdminEmail || '').trim().toLowerCase();
    }
    function getDefaultTreeId() { return 'tree-' + getArchiveId(); }
    function applyOsFirebaseConfig() {
      const fb = getOsConfig().firebase;
      if (fb && fb.apiKey) window.FIREBASE_CONFIG = fb;
    }
    function applyConfigToDom() {
      const title = getSiteTitle();
      document.querySelectorAll('[data-site-title]').forEach((el) => { el.textContent = title; });
      document.querySelectorAll('[data-archive-path]').forEach((el) => { el.textContent = getArchiveDocPath(); });
      document.querySelectorAll('[data-archive-log-path]').forEach((el) => { el.textContent = getArchiveLogDocPath(); });
      document.querySelectorAll('[data-super-admin-email]').forEach((el) => {
        const email = getConfiguredSuperAdminEmail();
        el.textContent = email || 'the archive owner';
      });
      const apple = document.querySelector('meta[name="apple-mobile-web-app-title"]');
      if (apple) apple.setAttribute('content', title);
    }
    applyOsFirebaseConfig();


    const OSR_LANG_KEY = 'osr_ui_lang_v1';
    const OSR_I18N = {
      en: {
        langName: 'English',
        language: 'Language',
        signIn: 'Sign in',
        signOut: 'Sign Out',
        admin: 'Admin',
        profile: 'Profile',
        tree: 'Tree',
        outline: 'Outline',
        kinship: 'Kinship',
        print: 'Print',
        printPdf: 'Print / Save as PDF',
        search: 'Find a person, place, year, or notes…',
        mergePeople: 'Merge duplicate people',
        takePhoto: 'Take photo',
        chooseGallery: 'Choose from gallery',
        facts: 'Facts',
        photos: 'Photos & videos',
        biography: 'Biography',
        family: 'Immediate family',
        more: 'More',
        edit: 'Edit',
        add: 'Add',
        cancel: 'Cancel',
        save: 'Save',
        fit: 'Fit',
        me: 'Me',
        goToMe: 'Go to me (H)',
        showFullTree: 'Show full tree',
        focusView: 'Focus view',
        settings: 'Settings',
        peopleAccess: 'People & Access',
        changeLog: 'Change log',
        data: 'Data',
        overview: 'Overview',
        inviteTitle: 'Invite someone by email',
        inviteHelp: 'Adds the address to the access list, then gives you a link and a mailto draft. Email is not sent automatically.',
        inviteEmail: 'Email address',
        inviteRole: 'Role',
        inviteRoleView: 'View',
        inviteRoleEdit: 'Edit',
        createInvite: 'Create invite',
        copyLink: 'Copy invite text',
        inviteOpenMail: 'Open in email app',
        close: 'Close',
        editProfile: 'Edit profile',
        givenName: 'First (and middle) name',
        surname: 'Last name',
        nickname: 'Nickname',
        sex: 'Sex',
        sexMale: 'Male',
        sexFemale: 'Female',
        sexUnknown: 'Unknown',
        livingStatus: 'Living status',
        living: 'Living',
        deceased: 'Deceased',
        statusUnknown: 'Unknown',
        openFullEdit: 'Open full edit panel →',
        unsavedTitle: 'Discard unsaved changes?',
        unsavedBody: 'You have unsaved edits. If you leave now, those changes will be lost.',
        unsavedDiscard: 'Discard',
        unsavedKeep: 'Keep editing'
      },
      hi: {
        langName: 'हिन्दी',
        language: 'भाषा',
        signIn: 'साइन इन',
        signOut: 'साइन आउट',
        admin: 'प्रशासन',
        profile: 'प्रोफ़ाइल',
        tree: 'वृक्ष',
        outline: 'सूची',
        kinship: 'रिश्ते',
        print: 'प्रिंट',
        printPdf: 'प्रिंट / पीडीएफ सहेजें',
        search: 'व्यक्ति, स्थान, वर्ष या नोट खोजें…',
        mergePeople: 'दोहरी प्रविष्टियाँ मिलाएँ',
        takePhoto: 'फ़ोटो लें',
        chooseGallery: 'गैलरी से चुनें',
        facts: 'तथ्य',
        photos: 'फ़ोटो और वीडियो',
        biography: 'जीवन परिचय',
        family: 'निकट परिवार',
        more: 'और',
        edit: 'संपादित करें',
        add: 'जोड़ें',
        cancel: 'रद्द करें',
        save: 'सहेजें',
        fit: 'फ़िट',
        me: 'मैं',
        goToMe: 'मुझ पर जाएँ (H)',
        showFullTree: 'पूरा वृक्ष दिखाएँ',
        focusView: 'शाखा दृश्य',
        settings: 'सेटिंग्स',
        peopleAccess: 'लोग और पहुँच',
        changeLog: 'परिवर्तन लॉग',
        data: 'डेटा',
        overview: 'सारांश',
        inviteTitle: 'ईमेल से आमंत्रित करें',
        inviteHelp: 'पता पहुँच सूची में जुड़ जाता है, फिर आपको लिंक और मेल ड्राफ़्ट मिलता है। ईमेल अपने आप नहीं भेजा जाता।',
        inviteEmail: 'ईमेल पता',
        inviteRole: 'भूमिका',
        inviteRoleView: 'देखें',
        inviteRoleEdit: 'संपादन',
        createInvite: 'आमंत्रण बनाएँ',
        copyLink: 'आमंत्रण पाठ कॉपी करें',
        inviteOpenMail: 'ईमेल ऐप में खोलें',
        close: 'बंद करें',
        editProfile: 'प्रोफ़ाइल संपादित करें',
        givenName: 'पहला (और मध्य) नाम',
        surname: 'उपनाम',
        nickname: 'उपनाम (निकनेम)',
        sex: 'लिंग',
        sexMale: 'पुरुष',
        sexFemale: 'महिला',
        sexUnknown: 'अज्ञात',
        livingStatus: 'जीवित स्थिति',
        living: 'जीवित',
        deceased: 'दिवंगत',
        statusUnknown: 'अज्ञात',
        openFullEdit: 'पूरा संपादन पैनल खोलें →',
        unsavedTitle: 'बिना सहेजे बदलाव छोड़ें?',
        unsavedBody: 'आपके कुछ बदलाव सहेजे नहीं गए हैं। अभी गए तो वे बदलाव खो जाएँगे।',
        unsavedDiscard: 'छोड़ें',
        unsavedKeep: 'संपादन जारी रखें'
      },
      mr: {
        langName: 'मराठी',
        language: 'भाषा',
        signIn: 'साइन इन',
        signOut: 'साइन आउट',
        admin: 'प्रशासन',
        profile: 'प्रोफाइल',
        tree: 'वृक्ष',
        outline: 'यादी',
        kinship: 'नाते',
        print: 'प्रिंट',
        printPdf: 'प्रिंट / पीडीएफ जतन करा',
        search: 'व्यक्ती, ठिकाण, वर्ष किंवा टिपा शोधा…',
        mergePeople: 'जुळ्या नोंदी एकत्र करा',
        takePhoto: 'फोटो काढा',
        chooseGallery: 'गॅलरीतून निवडा',
        facts: 'तथ्य',
        photos: 'फोटो आणि व्हिडिओ',
        biography: 'चरित्र',
        family: 'निकटचे कुटुंब',
        more: 'अधिक',
        edit: 'संपादित करा',
        add: 'जोडा',
        cancel: 'रद्द करा',
        save: 'जतन करा',
        fit: 'फिट',
        me: 'मी',
        goToMe: 'माझ्याकडे जा (H)',
        showFullTree: 'संपूर्ण वृक्ष दाखवा',
        focusView: 'शाखा दृश्य',
        settings: 'सेटिंग्ज',
        peopleAccess: 'लोक आणि प्रवेश',
        changeLog: 'बदलांची नोंद',
        data: 'डेटा',
        overview: 'आढावा',
        inviteTitle: 'ईमेलने आमंत्रित करा',
        inviteHelp: 'पत्ता प्रवेश यादीत जोडला जातो, नंतर तुम्हाला लिंक आणि मेल मसुदा मिळतो. ईमेल आपोआप पाठवला जात नाही.',
        inviteEmail: 'ईमेल पत्ता',
        inviteRole: 'भूमिका',
        inviteRoleView: 'पहा',
        inviteRoleEdit: 'संपादन',
        createInvite: 'आमंत्रण तयार करा',
        copyLink: 'आमंत्रण मजकूर कॉपी करा',
        inviteOpenMail: 'ईमेल अॅपमध्ये उघडा',
        close: 'बंद करा',
        editProfile: 'प्रोफाइल संपादित करा',
        givenName: 'पहिले (आणि मधले) नाव',
        surname: 'आडनाव',
        nickname: 'टोपणनाव',
        sex: 'लिंग',
        sexMale: 'पुरुष',
        sexFemale: 'स्त्री',
        sexUnknown: 'अज्ञात',
        livingStatus: 'जिवंत स्थिती',
        living: 'जिवंत',
        deceased: 'दिवंगत',
        statusUnknown: 'अज्ञात',
        openFullEdit: 'संपूर्ण संपादन पॅनेल उघडा →',
        unsavedTitle: 'जतन न केलेले बदल रद्द करायचे?',
        unsavedBody: 'तुमचे काही बदल जतन झालेले नाहीत. आता निघालात तर ते बदल गमावले जातील.',
        unsavedDiscard: 'सोडून द्या',
        unsavedKeep: 'संपादन सुरू ठेवा'
      }
    };


    function ensureLanguageSwitcher() {
      const slots = [document.getElementById('ui-language-slot'), document.getElementById('ui-language-slot-menu')];
      slots.forEach(slot => {
        if (!slot) return;
        if (!slot.querySelector('#ui-language-select') && !slot.querySelector('select')) {
          slot.innerHTML = languageSwitcherHtml();
        }
      });
      // if both slots exist, keep a single select in the header and a clone in the menu with a different id
      const menu = document.getElementById('ui-language-slot-menu');
      if (menu) {
        const sel = menu.querySelector('select');
        if (sel) { sel.id = 'ui-language-select-menu'; sel.value = getUiLanguage(); }
      }
    }

    function getUiLanguage() {
      try {
        const stored = (localStorage.getItem(OSR_LANG_KEY) || '').trim();
        if (OSR_I18N[stored]) return stored;
      } catch (e) {}
      return 'en';
    }

    function t(key, fallback) {
      const lang = getUiLanguage();
      const dict = OSR_I18N[lang] || OSR_I18N.en;
      if (dict[key] != null) return dict[key];
      if (OSR_I18N.en[key] != null) return OSR_I18N.en[key];
      return fallback != null ? fallback : key;
    }

    function applyI18n(root) {
      const scope = root || document;
      const lang = getUiLanguage();
      document.documentElement.setAttribute('lang', lang);
      scope.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (!key) return;
        const translated = t(key, el.getAttribute('data-i18n-fallback') || el.textContent);
        if (el.childElementCount && el.querySelector('span[data-i18n-label], [data-i18n-label]')) {
          const label = el.querySelector('span[data-i18n-label], [data-i18n-label]');
          if (label) label.textContent = translated;
        } else if (!el.childElementCount) {
          el.textContent = translated;
        } else {
          const textNode = Array.from(el.childNodes).find(n => n.nodeType === 3 && n.textContent.trim());
          if (textNode) textNode.textContent = (el.childElementCount ? ' ' : '') ? translated : translated;
          else {
            const span = el.querySelector('span:last-child');
            if (span && !span.children.length) span.textContent = translated;
          }
        }
      });
      scope.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
        el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder'), el.getAttribute('placeholder') || ''));
      });
      scope.querySelectorAll('[data-i18n-title]').forEach(el => {
        el.setAttribute('title', t(el.getAttribute('data-i18n-title'), el.getAttribute('title') || ''));
      });
      scope.querySelectorAll('[data-i18n-aria]').forEach(el => {
        el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'), el.getAttribute('aria-label') || ''));
      });
      const select = document.getElementById('ui-language-select');
      if (select && select.value !== lang) select.value = lang;
    }

    function setUiLanguage(lang) {
      const next = OSR_I18N[lang] ? lang : 'en';
      try { localStorage.setItem(OSR_LANG_KEY, next); } catch (e) {}
      document.documentElement.setAttribute('lang', next);
      applyI18n(document);
      if (typeof renderAll === 'function') renderAll();
      if (typeof renderAdmin === 'function') renderAdmin();
    }

    function languageSwitcherHtml() {
      const lang = getUiLanguage();
      return `<label class="inline-flex items-center gap-1 text-[11px] text-slate-600">
        <span class="sr-only" data-i18n="language">Language</span>
        <select id="ui-language-select" aria-label="${t('language', 'Language')}" class="px-2 py-1.5 min-h-[36px] text-xs bg-white border border-parchment-300 rounded-lg">
          <option value="en" ${lang === 'en' ? 'selected' : ''}>English</option>
          <option value="hi" ${lang === 'hi' ? 'selected' : ''}>हिन्दी</option>
          <option value="mr" ${lang === 'mr' ? 'selected' : ''}>मराठी</option>
        </select>
      </label>`;
    }

        const LEGACY_STORAGE_KEYS = ['genealogy_studio_shared_v1', 'genealogy_studio_v1_state'];

    function purgeLocalCachedRecords() {
      LEGACY_STORAGE_KEYS.forEach(k => {
        try { window.localStorage.removeItem(k); } catch (e) {}
      });
    }

    // Immediately ensure no unauthenticated records linger in localStorage
    purgeLocalCachedRecords();

    let firebaseApp = null;
    let auth = null;
    let db = null;
    const PHOTO_MAX_EDGE = 1600;
    const PHOTO_JPEG_QUALITY = 0.82;
    const PHOTO_MAX_BYTES = 900 * 1024;
    function getStoragePhotoPrefix() { return getArchiveDocPath() + '/portraits'; }

    function getConfiguredStorageBucket() {
      const raw = (typeof firebaseApp !== 'undefined' && firebaseApp && firebaseApp.options && firebaseApp.options.storageBucket)
        || (window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.storageBucket)
        || 'our-shared-roots.firebasestorage.app';
      return String(raw).replace(/^gs:\/\//, '').trim().toLowerCase();
    }

    function bucketsMatch(urlBucket, configured) {
      const a = String(urlBucket || '').toLowerCase();
      const b = String(configured || '').toLowerCase();
      if (!a || !b) return false;
      if (a === b) return true;
      const strip = (s) => s.replace(/\.firebasestorage\.app$/, '').replace(/\.appspot\.com$/, '');
      return strip(a) === strip(b);
    }

    function storagePathFromPortraitUrl(url) {
      const raw = String(url || '').trim();
      if (!raw || /^data:/i.test(raw) || /^blob:/i.test(raw)) return null;
      let parsed;
      try { parsed = new URL(raw); } catch (e) { return null; }
      if (parsed.protocol !== 'https:') return null;
      const configured = getConfiguredStorageBucket();
      let objectPath = null;
      const classic = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
      if (classic) {
        if (!bucketsMatch(decodeURIComponent(classic[1]), configured)) return null;
        objectPath = decodeURIComponent(classic[2]);
      } else if (bucketsMatch(parsed.hostname, configured) || parsed.hostname.toLowerCase().endsWith('.firebasestorage.app')) {
        if (!bucketsMatch(parsed.hostname, configured) && parsed.hostname.toLowerCase() !== configured) return null;
        objectPath = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      }
      if (!objectPath) return null;
      objectPath = objectPath.split('?')[0].replace(/^\/+/, '');
      if (objectPath.includes('..')) return null;
      const prefix = getStoragePhotoPrefix() + '/';
      if (!objectPath.startsWith(prefix)) return null;
      return objectPath;
    }

    function isOurStoragePortraitUrl(url) {
      return Boolean(storagePathFromPortraitUrl(url));
    }

    function collectPhotoUrlsFromState(stateObj) {
      const urls = [];
      Object.values((stateObj || {}).persons || {}).forEach((person) => {
        if (!person) return;
        if (person.photoUrl) urls.push(person.photoUrl);
        (person.media || []).forEach((item) => { if (item && item.url) urls.push(item.url); });
      });
      return urls;
    }

    function collectOurPortraitUrlsFromState(stateObj) {
      const set = new Set();
      collectPhotoUrlsFromState(stateObj).forEach((url) => {
        if (isOurStoragePortraitUrl(url)) set.add(url);
      });
      return set;
    }

    let deletePhotoFromStorageImpl = null;
    function setTestStorageDelete(fn) { deletePhotoFromStorageImpl = fn; }

    async function deleteOurStoragePortrait(url) {
      if (!isOurStoragePortraitUrl(url)) return { ok: false, skipped: true };
      const path = storagePathFromPortraitUrl(url);
      try {
        if (typeof deletePhotoFromStorageImpl === 'function') {
          return await deletePhotoFromStorageImpl(url);
        }
        if (!path || !firebaseStorage) return { ok: false, skipped: true };
        await deleteObject(ref(firebaseStorage, path));
        return { ok: true, path };
      } catch (err) {
        const code = String((err && err.code) || '');
        if (code === 'storage/object-not-found' || /object-not-found/i.test(code + ' ' + String(err && err.message || ''))) {
          return { ok: true, missing: true, path };
        }
        console.warn('Could not delete storage portrait', path, err);
        return { ok: false, error: err, path };
      }
    }

    async function cleanupOrphanStoragePortraits(previousUrls, stateObj = appState) {
      const stillUsed = collectOurPortraitUrlsFromState(stateObj);
      const previous = previousUrls instanceof Set ? previousUrls : new Set(previousUrls || []);
      const deleted = [];
      for (const url of previous) {
        if (stillUsed.has(url)) continue;
        if (!isOurStoragePortraitUrl(url)) continue;
        const result = await deleteOurStoragePortrait(url);
        deleted.push({ url, result });
      }
      return deleted;
    }

    function scheduleOrphanPortraitCleanup(previousUrls, writeResult) {
      return Promise.resolve(writeResult).then((res) => {
        if (res && res.ok === false) return [];
        return cleanupOrphanStoragePortraits(previousUrls);
      }).catch((err) => {
        console.warn('Portrait cleanup skipped:', err);
        return [];
      });
    }



    let firebaseStorage = null;

    let appCheckInstance = null;

    function getAppCheckOptions() {
      const cfg = window.OSR_APPCHECK || {};
      const siteKey = String(cfg.siteKey || window.FIREBASE_CONFIG?.appCheckSiteKey || '').trim();
      return { siteKey, enterprise: Boolean(cfg.enterprise) };
    }

    function isAppCheckConfigured() {
      return Boolean(getAppCheckOptions().siteKey);
    }

    function startAppCheckIfConfigured(app) {
      const { siteKey, enterprise } = getAppCheckOptions();
      if (!app || !siteKey) {
        appCheckInstance = null;
        return null;
      }
      try {
        const provider = enterprise ? new ReCaptchaEnterpriseProvider(siteKey) : new ReCaptchaV3Provider(siteKey);
        appCheckInstance = initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
        return appCheckInstance;
      } catch (err) {
        console.error('App Check failed to start', err);
        appCheckInstance = null;
        return null;
      }
    }

    let uploadPhotoToStorageImpl = null;

    function isDataImageUrl(url) {
      return /^data:image\//i.test(String(url || '').trim());
    }

    function collectInlinePhotos(stateObj) {
      const state = stateObj || appState;
      const found = [];
      Object.values(state.persons || {}).forEach(person => {
        if (!person) return;
        if (isDataImageUrl(person.photoUrl)) {
          found.push({ personId: person.id, field: 'photoUrl' });
        }
        (person.media || []).forEach((item, index) => {
          if (item && isDataImageUrl(item.url)) {
            found.push({ personId: person.id, field: 'media', index, id: item.id });
          }
        });
      });
      return found;
    }

    function dataUrlToBlob(dataUrl) {
      const parts = String(dataUrl || '').split(',');
      const head = parts[0] || '';
      const body = parts[1] || '';
      const mime = (head.match(/data:([^;]+)/i) || [])[1] || 'image/jpeg';
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }

    async function compressImageBlob(blob, opts) {
      const maxEdge = (opts && opts.maxEdge) || PHOTO_MAX_EDGE;
      const qualityStart = (opts && opts.quality) || PHOTO_JPEG_QUALITY;
      if (!blob) throw new Error('No image to compress.');
      let bitmap;
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(blob);
      } else {
        bitmap = await new Promise((resolve, reject) => {
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
          img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
          img.src = url;
        });
      }
      try {
        let width = bitmap.width;
        let height = bitmap.height;
        if (width > maxEdge || height > maxEdge) {
          const scale = maxEdge / Math.max(width, height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, width, height);
        let quality = qualityStart;
        let out = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        while (out && out.size > PHOTO_MAX_BYTES && quality > 0.5) {
          quality = Math.max(0.5, quality - 0.08);
          out = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        }
        if (!out) throw new Error('Could not compress that image.');
        out._width = width;
        out._height = height;
        return out;
      } finally {
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      }
    }

    function setTestStorageUpload(fn) {
      uploadPhotoToStorageImpl = fn || null;
    }

    async function uploadPortraitBlob(personId, blob) {
      if (typeof uploadPhotoToStorageImpl === 'function') {
        return uploadPhotoToStorageImpl(personId, blob);
      }
      if (!firebaseStorage) {
        throw new Error('Photo storage is not available yet. Enable Firebase Storage in the Firebase console, deploy storage.rules, then reload.');
      }
      const safeId = String(personId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
      const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
      const path = `${getStoragePhotoPrefix()}/${safeId}/${name}`;
      const storageRef = ref(firebaseStorage, path);
      await uploadBytes(storageRef, blob, { contentType: 'image/jpeg', cacheControl: 'public,max-age=31536000' });
      return getDownloadURL(storageRef);
    }

    async function saveUploadedPortrait(personId, fileOrBlob, opts) {
      const options = opts || {};
      const compressed = await compressImageBlob(fileOrBlob);
      const url = await uploadPortraitBlob(personId, compressed);
      const caption = options.caption || '';
      const setAsAvatar = options.setAsAvatar !== false;
      const summary = 'Added portrait photo';
      const run = (state) => {
        const person = state.persons[personId];
        if (!person) throw new Error('That person is no longer in the tree.');
        person.media = person.media || [];
        person.media.push({ id: generateId('med'), url, caption, source: 'storage' });
        if (setAsAvatar || !person.photoUrl || isDataImageUrl(person.photoUrl)) person.photoUrl = url;
      };
      if (typeof commitMutation === 'function') commitMutation(summary, run, 'Tree Data');
      else if (typeof commitTreeDataMutation === 'function') await commitTreeDataMutation(summary, run);
      else throw new Error('Could not save the photo to the tree.');
      return url;
    }

    async function migrateInlinePhotos(stateObj, progressFn) {
      const state = stateObj || appState;
      const found = collectInlinePhotos(state);
      if (!found.length) return { ok: true, migrated: 0, failed: 0, total: 0 };
      const replacements = [];
      let failed = 0;
      for (let i = 0; i < found.length; i++) {
        const item = found[i];
        if (progressFn) progressFn(i, found.length, item);
        try {
          const person = state.persons[item.personId];
          const raw = item.field === 'photoUrl' ? person.photoUrl : (person.media[item.index] && person.media[item.index].url);
          const blob = dataUrlToBlob(raw);
          const compressed = await compressImageBlob(blob);
          const url = await uploadPortraitBlob(item.personId, compressed);
          replacements.push({ ...item, url });
        } catch (err) {
          failed += 1;
          console.error('Photo migration failed', err);
        }
      }
      if (replacements.length) {
        const run = (s) => {
          replacements.forEach(item => {
            const person = s.persons[item.personId];
            if (!person) return;
            if (item.field === 'photoUrl') person.photoUrl = item.url;
            else if (person.media && person.media[item.index]) person.media[item.index].url = item.url;
          });
        };
        if (typeof commitMutation === 'function') commitMutation(`Uploaded ${replacements.length} embedded photo${replacements.length === 1 ? '' : 's'} to Storage`, run, 'Tree Data');
        else if (typeof commitTreeDataMutation === 'function') await commitTreeDataMutation(`Uploaded ${replacements.length} embedded photos to Storage`, run);
        else run(state);
      }
      return { ok: failed === 0, migrated: replacements.length, failed, total: found.length };
    }

    let firebaseUser = null;
    let unsubscribeArchive = null;
    let unsubscribeLog = null;
    let authStateResolved = false;
    let authGeneration = 0; // guards against stale async work when the account changes mid-load

    let syncChannel = null;
    let authChannel = null;
    try {
      if ('BroadcastChannel' in window) {
        syncChannel = new BroadcastChannel('genealogy_studio_sync');
        authChannel = new BroadcastChannel('genealogy_studio_auth');
      }
    } catch (e) {
      syncChannel = null;
      authChannel = null;
    }

    /* =====================================================================
     * 1. CORE UTILITY, DATE & AGE CALCULATION HELPERS
     * ===================================================================== */



    function escapeAttr(str) {
      return escapeHtml(str);
    }

    // Only https:// image links are shown. data:, http:, blob: and relative
    // addresses are rejected so an embedded data URL cannot run script or
    // bloat the archive. Existing non-https values stay in the record but
    // do not render; isBlockedImageUrl flags them in the profile.
    function safeImageUrl(url) {
      const s = String(url || '').trim();
      if (!s) return '';
      if (/^https:\/\//i.test(s)) return s;
      return '';
    }

    function isBlockedImageUrl(url) {
      const s = String(url || '').trim();
      return Boolean(s && !safeImageUrl(s));
    }

    function describeBlockedImageUrl(url) {
      const s = String(url || '').trim();
      if (!s) return '';
      if (/^data:/i.test(s)) return 'This image is stored as an embedded data URL and is no longer displayed. Use Take photo / Choose from gallery, or upload embedded photos from the Admin Data tab.';
      return 'Only https:// image links are displayed. This address was skipped.';
    }

    function normEmail(email) {
      return String(email || '').trim().toLowerCase();
    }

    function toRomanNumeral(num) {
      const lookup = [['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]];
      let n = Math.max(1, Math.floor(num));
      let out = '';
      for (const [sym, val] of lookup) {
        while (n >= val) { out += sym; n -= val; }
      }
      return out;
    }

    const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const MONTH_NAMES_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const MONTH_LOOKUP = {
      JAN: 0, JANUARY: 0,
      FEB: 1, FEBRUARY: 1,
      MAR: 2, MARCH: 2,
      APR: 3, APRIL: 3,
      MAY: 4,
      JUN: 5, JUNE: 5,
      JUL: 6, JULY: 6,
      AUG: 7, AUGUST: 7,
      SEP: 8, SEPT: 8, SEPTEMBER: 8,
      OCT: 9, OCTOBER: 9,
      NOV: 10, NOVEMBER: 10,
      DEC: 11, DECEMBER: 11
    };

    function normalizeDateQualifier(token) {
      if (!token) return null;
      const q = String(token).trim().toUpperCase();
      if (q === 'ABT' || q === 'ABOUT' || q === 'CIRCA' || q === 'EST' || q === 'CAL' || q === 'C' || q === 'CA') return 'ABT';
      if (q === 'BEF' || q === 'BEFORE') return 'BEF';
      if (q === 'AFT' || q === 'AFTER') return 'AFT';
      if (q === 'BET' || q === 'BETWEEN') return 'BET';
      return null;
    }

    function splitDateQualifier(raw) {
      const text = String(raw || '').trim();
      const m = text.match(/^(ABT|ABOUT|CIRCA|BEF|BEFORE|AFT|AFTER|EST|CAL|BET|BETWEEN|C\.|CA\.|C|CA)\b\.?\s*/i);
      if (!m) return { qualifier: null, body: text, raw: text };
      return { qualifier: normalizeDateQualifier(m[1].replace(/\.$/, '')), body: text.slice(m[0].length).trim(), raw: text };
    }

    function parseNumericDayMonthYear(body) {
      const num = String(body || '').trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
      if (!num) return null;
      let day = parseInt(num[1], 10);
      let month = parseInt(num[2], 10);
      const year = parseInt(num[3], 10);
      // Indian default is DD/MM/YYYY. If the second number cannot be a month
      // (e.g. 05/25/2007), treat it as MM/DD/YYYY instead.
      if (month > 12 && day >= 1 && day <= 12) {
        const swap = day; day = month; month = swap;
      }
      if (month < 1 || month > 12 || day < 1 || day > 31) return null;
      return { year, month: month - 1, day };
    }

    function parseOneDateBody(body, raw, qualifier) {
      const text = String(body || '').trim();
      if (!text) return null;

      const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      if (iso) {
        return { year: parseInt(iso[1], 10), month: parseInt(iso[2], 10) - 1, day: parseInt(iso[3], 10), raw, qualifier };
      }

      const numeric = parseNumericDayMonthYear(text);
      if (numeric) return { ...numeric, raw, qualifier };

      const ged = text.match(/^(\d{1,2})\s+([A-Z]+)\s+(\d{4})$/i);
      if (ged && MONTH_LOOKUP[ged[2].toUpperCase()] !== undefined) {
        return { year: parseInt(ged[3], 10), month: MONTH_LOOKUP[ged[2].toUpperCase()], day: parseInt(ged[1], 10), raw, qualifier };
      }

      const nat = text.match(/^([A-Z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
      if (nat && MONTH_LOOKUP[nat[1].toUpperCase()] !== undefined) {
        return { year: parseInt(nat[3], 10), month: MONTH_LOOKUP[nat[1].toUpperCase()], day: parseInt(nat[2], 10), raw, qualifier };
      }

      const my = text.match(/^([A-Z]+)\s+(\d{4})$/i);
      if (my && MONTH_LOOKUP[my[1].toUpperCase()] !== undefined) {
        return { year: parseInt(my[2], 10), month: MONTH_LOOKUP[my[1].toUpperCase()], day: null, raw, qualifier };
      }

      const yr = text.match(/^(\d{4})$/) || text.match(/\b(\d{4})\b/);
      if (yr) {
        return { year: parseInt(yr[1], 10), month: null, day: null, raw, qualifier };
      }
      return null;
    }

    function parseFlexibleDateParts(dateStr) {
      if (!dateStr) return null;
      const raw = typeof dateStr === 'object' ? (dateStr.original || dateStr.start || '') : String(dateStr).trim();
      if (!raw) return null;

      const split = splitDateQualifier(raw);
      if (split.qualifier === 'BET') {
        const range = split.body.match(/^(.*?)\s+AND\s+(.*)$/i);
        if (range) {
          const start = parseRangeSide(range[1], raw);
          const end = parseRangeSide(range[2], raw);
          if (start || end) {
            return { ...(start || end), qualifier: 'BET', rangeStart: start, rangeEnd: end, raw };
          }
        }
      }

      const parsed = parseOneDateBody(split.body, raw, split.qualifier);
      if (parsed) return parsed;
      // Last resort: keep a qualifier even if only a year can be pulled from the original string.
      const yr = raw.match(/\b(\d{4})\b/);
      if (yr) return { year: parseInt(yr[1], 10), month: null, day: null, raw, qualifier: split.qualifier };
      return null;
    }

    function qualifierPrefix(qualifier) {
      if (qualifier === 'ABT') return 'c. ';
      if (qualifier === 'BEF') return 'before ';
      if (qualifier === 'AFT') return 'after ';
      return '';
    }

    function formatParsedDate(parts, style = 'short') {
      if (!parts || !parts.year) return '';
      if (parts.month !== null && parts.month !== undefined && parts.day !== null && parts.day !== undefined) {
        const mName = style === 'long' ? MONTH_NAMES_LONG[parts.month] : MONTH_NAMES_SHORT[parts.month];
        return `${mName} ${parts.day} ${parts.year}`;
      }
      if (parts.month !== null && parts.month !== undefined) {
        const mName = style === 'long' ? MONTH_NAMES_LONG[parts.month] : MONTH_NAMES_SHORT[parts.month];
        return `${mName} ${parts.year}`;
      }
      return String(parts.year);
    }

    function formatDisplayDate(dateStr, style = 'short') {
      const parts = parseFlexibleDateParts(dateStr);
      if (!parts) return String(dateStr || '');
      if (parts.qualifier === 'BET' && (parts.rangeStart || parts.rangeEnd)) {
        const a = formatParsedDate(parts.rangeStart, style) || '…';
        const b = formatParsedDate(parts.rangeEnd, style) || '…';
        return `${a}–${b}`;
      }
      const core = formatParsedDate(parts, style);
      if (!core) return String(dateStr || '');
      return qualifierPrefix(parts.qualifier) + core;
    }


    const UNION_STATUSES = ['married', 'divorced', 'separated', 'widowed'];
    function normalizeUnionStatus(status) {
      const s = String(status || '').trim().toLowerCase();
      if (s === 'divorced' || s === 'separated' || s === 'widowed') return s;
      return 'married';
    }
    function unionIsFormer(status) {
      const s = normalizeUnionStatus(status);
      return s === 'divorced' || s === 'separated' || s === 'widowed';
    }
    function unionShowsDivorceFields(status) {
      const s = normalizeUnionStatus(status);
      return s === 'divorced' || s === 'separated';
    }
    function unionStatusLabel(status) {
      const s = normalizeUnionStatus(status);
      return { married: 'Married', divorced: 'Divorced', separated: 'Separated', widowed: 'Widowed' }[s];
    }
    function unionSpouseHeading(status) {
      return unionIsFormer(status) ? 'Former spouse' : 'Spouse';
    }
    function unionFactTitle(status) {
      const s = normalizeUnionStatus(status);
      if (s === 'divorced') return 'Divorce / Union:';
      if (s === 'separated') return 'Separation:';
      if (s === 'widowed') return 'Widowed:';
      return 'Marriage to:';
    }
    function unionLineStyle(status) {
      const s = normalizeUnionStatus(status);
      if (s === 'divorced') return { stroke: '#DC2626', dash: '5,4' };
      if (s === 'separated') return { stroke: '#D97706', dash: '1.5,3.5' };
      if (s === 'widowed') return { stroke: '#6B7280', dash: '' };
      return { stroke: '#94A3B8', dash: '' };
    }
    function unionStatusOptionsHtml(selected) {
      const cur = normalizeUnionStatus(selected);
      return UNION_STATUSES.map((s) => `<option value="${s}"${s === cur ? ' selected' : ''}>${unionStatusLabel(s)}</option>`).join('');
    }
    function linkageOptionsHtml(selected) {
      const cur = normalizeLinkage(selected);
      return `<option value="biological"${cur === 'biological' ? ' selected' : ''}>Biological</option>`
        + `<option value="adoptive"${cur === 'adoptive' ? ' selected' : ''}>Adopted</option>`
        + `<option value="step"${cur === 'step' ? ' selected' : ''}>Step</option>`
        + `<option value="foster"${cur === 'foster' ? ' selected' : ''}>Foster</option>`
        + `<option value="guardian"${cur === 'guardian' ? ' selected' : ''}>Guardian</option>`;
    }

    const QE_PREFIX_OPTIONS = ['', 'Mr.', 'Mrs.', 'Ms.', 'Miss', 'Dr.', 'Prof.', 'Shri', 'Smt.', 'Sri'];
    const QE_SUFFIX_OPTIONS = ['', 'Jr.', 'Sr.', 'II', 'III', 'IV', 'Ph.D.', 'M.D.'];
    const QE_MODE_OPTIONS = [
      { value: 'exact', label: 'Exactly' },
      { value: 'BEF', label: 'Before' },
      { value: 'AFT', label: 'After' },
      { value: 'ABT', label: 'Circa' },
      { value: 'unsure', label: 'Unsure' },
      { value: 'BET', label: 'Between' },
      { value: 'free', label: 'Free text' }
    ];
    const QE_SIDE_OPTIONS = [
      { value: 'exact', label: 'Exactly' },
      { value: 'BEF', label: 'Before' },
      { value: 'AFT', label: 'After' },
      { value: 'ABT', label: 'Circa' },
      { value: 'unsure', label: 'Unsure' }
    ];
    let quickEditPersonId = null;

    function quickEditIsOpen() {
      const modal = document.getElementById('modal-quick-edit');
      return Boolean(modal && !modal.classList.contains('hidden'));
    }

    function parseRangeSide(sideRaw, wholeRaw) {
      const text = String(sideRaw || '').trim();
      if (!text) return null;
      const split = splitDateQualifier(text);
      const q = split.qualifier === 'BET' ? null : split.qualifier;
      return parseOneDateBody(split.body || text, wholeRaw, q);
    }

    function qeSideQual(q) {
      if (q === 'ABT' || q === 'BEF' || q === 'AFT') return q;
      return 'exact';
    }

    function dateStringToQe(dateStr) {
      const raw = typeof dateStr === 'string' ? dateStr.trim() : '';
      const empty = {
        mode: 'exact', startQ: 'exact', year: '', month: '', day: '',
        endQ: 'exact', endYear: '', endMonth: '', endDay: '', free: raw
      };
      if (!raw) return empty;
      const parsed = parseFlexibleDateParts(raw);
      if (!parsed) return { ...empty, mode: 'free', free: raw };
      const ymd = (side) => ({
        year: side && side.year ? side.year : '',
        month: (side && side.month != null) ? (side.month + 1) : '',
        day: (side && side.day != null) ? side.day : ''
      });
      if (parsed.qualifier === 'BET' && (parsed.rangeStart || parsed.rangeEnd)) {
        const s = ymd(parsed.rangeStart);
        const e = ymd(parsed.rangeEnd);
        return {
          mode: 'BET',
          startQ: qeSideQual(parsed.rangeStart && parsed.rangeStart.qualifier),
          year: s.year, month: s.month, day: s.day,
          endQ: qeSideQual(parsed.rangeEnd && parsed.rangeEnd.qualifier),
          endYear: e.year, endMonth: e.month, endDay: e.day,
          free: raw
        };
      }
      const core = ymd(parsed);
      if (parsed.qualifier === 'ABT' || parsed.qualifier === 'BEF' || parsed.qualifier === 'AFT') {
        return { ...empty, mode: parsed.qualifier, startQ: parsed.qualifier, year: core.year, month: core.month, day: core.day, free: raw };
      }
      if (parsed.year || parsed.month != null || parsed.day != null) {
        return { ...empty, mode: 'exact', year: core.year, month: core.month, day: core.day, free: raw };
      }
      return { ...empty, mode: 'free', free: raw };
    }

    function formatQeYmd(q, y, m, d) {
      const year = parseInt(y, 10);
      const month = parseInt(m, 10);
      const day = parseInt(d, 10);
      const hasY = Number.isFinite(year) && year > 0;
      const hasM = Number.isFinite(month) && month >= 1 && month <= 12;
      const hasD = Number.isFinite(day) && day >= 1 && day <= 31;
      if (!hasY) return '';
      let body = '';
      if (hasD && hasM) body = `${MONTH_NAMES_SHORT[month - 1]} ${day} ${year}`;
      else if (hasM) body = `${MONTH_NAMES_SHORT[month - 1]} ${year}`;
      else body = String(year);
      const qual = q === 'unsure' ? 'ABT' : q;
      if (qual === 'ABT' || qual === 'BEF' || qual === 'AFT') return `${qual} ${body}`;
      return body;
    }

    function qeToDateString(parts) {
      if (!parts) return '';
      if (parts.mode === 'free') return String(parts.free || '').trim();
      if (parts.mode === 'BET') {
        const a = formatQeYmd(parts.startQ, parts.year, parts.month, parts.day);
        const b = formatQeYmd(parts.endQ, parts.endYear, parts.endMonth, parts.endDay);
        if (!a && !b) return '';
        if (!a) return b;
        if (!b) return a;
        return `BET ${a} AND ${b}`;
      }
      const q = parts.mode === 'unsure' ? 'ABT' : parts.mode;
      return formatQeYmd(q === 'exact' ? 'exact' : q, parts.year, parts.month, parts.day);
    }

    function qeOptionList(options, selected) {
      const extra = (selected && !options.includes(selected)) ? [selected] : [];
      return [...options, ...extra].map((opt) => {
        const label = opt || '';
        const sel = opt === selected ? ' selected' : '';
        return `<option value="${escapeAttr(opt)}"${sel}>${escapeHtml(label)}</option>`;
      }).join('');
    }

    function qeSelectOptions(items, selected) {
      return items.map((item) => {
        const sel = item.value === selected ? ' selected' : '';
        return `<option value="${escapeAttr(item.value)}"${sel}>${escapeHtml(item.label)}</option>`;
      }).join('');
    }

    function qeMonthOptions(selected) {
      const val = selected ? String(selected) : '';
      const months = MONTH_NAMES_SHORT.map((name, i) => {
        const v = String(i + 1);
        return `<option value="${v}"${v === val ? ' selected' : ''}>${name}</option>`;
      }).join('');
      return `<option value="">Month</option>${months}`;
    }

    function qeDateControlsHtml(name, dateStr) {
      const p = dateStringToQe(dateStr);
      const isFree = p.mode === 'free';
      const isBet = p.mode === 'BET';
      return `
        <div class="space-y-1.5" data-qe-date="${escapeAttr(name)}">
          <select data-qe-mode aria-label="${escapeAttr(name + ' qualifier')}" class="px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg max-w-full">
            ${qeSelectOptions(QE_MODE_OPTIONS, p.mode)}
          </select>
          <div data-qe-mdy class="${isFree ? 'hidden' : ''} flex flex-wrap gap-1.5">
            <select data-qe-start-q aria-label="${escapeAttr(name + ' start qualifier')}" class="${isBet ? '' : 'hidden '}px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">${qeSelectOptions(QE_SIDE_OPTIONS, p.startQ)}</select>
            <select data-qe-month aria-label="${escapeAttr(name + ' month')}" class="px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">${qeMonthOptions(p.month)}</select>
            <input data-qe-day type="number" inputmode="numeric" min="1" max="31" placeholder="Day" aria-label="${escapeAttr(name + ' day')}" value="${escapeAttr(p.day)}" class="w-16 px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
            <input data-qe-year type="number" inputmode="numeric" min="1" max="9999" placeholder="Year" aria-label="${escapeAttr(name + ' year')}" value="${escapeAttr(p.year)}" class="w-20 px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
          </div>
          <input data-qe-free type="text" placeholder="Date as written" aria-label="${escapeAttr(name + ' free text')}" value="${escapeAttr(p.free)}" class="${isFree ? '' : 'hidden '}w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
          <div data-qe-and class="${isBet ? '' : 'hidden'} space-y-1.5">
            <div class="text-[11px] font-medium text-slate-600">And</div>
            <div class="flex flex-wrap gap-1.5">
              <select data-qe-end-q aria-label="${escapeAttr(name + ' end qualifier')}" class="px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">${qeSelectOptions(QE_SIDE_OPTIONS, p.endQ)}</select>
              <select data-qe-end-month aria-label="${escapeAttr(name + ' end month')}" class="px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">${qeMonthOptions(p.endMonth)}</select>
              <input data-qe-end-day type="number" inputmode="numeric" min="1" max="31" placeholder="Day" aria-label="${escapeAttr(name + ' end day')}" value="${escapeAttr(p.endDay)}" class="w-16 px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
              <input data-qe-end-year type="number" inputmode="numeric" min="1" max="9999" placeholder="Year" aria-label="${escapeAttr(name + ' end year')}" value="${escapeAttr(p.endYear)}" class="w-20 px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
            </div>
          </div>
        </div>`;
    }

    function qeReadDate(name) {
      const box = document.querySelector(`#form-edit-person-profile [data-qe-date="${name}"], #modal-quick-edit [data-qe-date="${name}"], [data-qe-date="${name}"]`);
      if (!box) return '';
      return qeToDateString({
        mode: box.querySelector('[data-qe-mode]')?.value || 'exact',
        startQ: box.querySelector('[data-qe-start-q]')?.value || 'exact',
        year: box.querySelector('[data-qe-year]')?.value || '',
        month: box.querySelector('[data-qe-month]')?.value || '',
        day: box.querySelector('[data-qe-day]')?.value || '',
        endQ: box.querySelector('[data-qe-end-q]')?.value || 'exact',
        endYear: box.querySelector('[data-qe-end-year]')?.value || '',
        endMonth: box.querySelector('[data-qe-end-month]')?.value || '',
        endDay: box.querySelector('[data-qe-end-day]')?.value || '',
        free: box.querySelector('[data-qe-free]')?.value || ''
      });
    }

    function qeSyncDateUi(box) {
      if (!box) return;
      const mode = box.querySelector('[data-qe-mode]')?.value || 'exact';
      const isFree = mode === 'free';
      const isBet = mode === 'BET';
      const startQ = box.querySelector('[data-qe-start-q]');
      if (startQ) startQ.classList.toggle('hidden', !isBet);
      box.querySelector('[data-qe-mdy]')?.classList.toggle('hidden', isFree);
      const free = box.querySelector('[data-qe-free]');
      if (free) free.classList.toggle('hidden', !isFree);
      box.querySelector('[data-qe-and]')?.classList.toggle('hidden', !isBet);
    }

    function qeFillAffixSelect(sel, options, current) {
      if (!sel) return;
      // The edit panel now uses a text box with suggestions (so डॉ. can be typed);
      // a <select> is still filled with its options.
      if (sel.tagName === 'SELECT') sel.innerHTML = qeOptionList(options, current || '');
      sel.value = current || '';
    }

    function qeSetAvatar(person) {
      const wrap = document.getElementById('qe-avatar-wrap');
      const img = document.getElementById('qe-avatar-img');
      const svg = document.getElementById('qe-avatar-svg');
      if (!wrap || !img || !svg) return;
      wrap.className = person.sex === 'F'
        ? 'w-16 h-16 rounded-full border-2 border-rose-300 bg-rose-50/70 flex items-center justify-center overflow-hidden shrink-0'
        : person.sex === 'M'
          ? 'w-16 h-16 rounded-full border-2 border-sky-300 bg-sky-50/70 flex items-center justify-center overflow-hidden shrink-0'
          : 'w-16 h-16 rounded-full border-2 border-slate-300 bg-slate-100 flex items-center justify-center overflow-hidden shrink-0';
      const safePortrait = person.photoUrl ? safeImageUrl(person.photoUrl) : '';
      if (safePortrait) {
        img.src = safePortrait;
        img.classList.remove('hidden');
        svg.classList.add('hidden');
        svg.innerHTML = '';
      } else {
        img.removeAttribute('src');
        img.classList.add('hidden');
        svg.classList.remove('hidden');
        svg.innerHTML = getSilhouetteSvgInner(person.sex);
      }
    }

    function qeSpouseBlockHtml(person) {
      const unions = unionsForPerson(person.id);
      if (!unions.length) return '';
      return unions.map((fam) => {
        const spouseId = [fam.partner1Id, fam.partner2Id].find((id) => id && id !== person.id);
        const spouse = spouseId ? appState.persons[spouseId] : null;
        const status = normalizeUnionStatus(fam.status);
        const heading = unionSpouseHeading(status);
        const name = spouse ? getDisplayNameWithMaiden(spouse) : 'Unknown';
        const showEnd = unionShowsDivorceFields(status);
        return `
          <div class="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3" data-qe-union="${escapeAttr(fam.id)}">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-600" data-qe-union-heading>${escapeHtml(heading)}</div>
            <div class="text-sm font-medium text-slate-900">${escapeHtml(name)}</div>
            <label class="block text-[11px] font-medium text-slate-600 mb-1" for="qe-union-status-${escapeAttr(fam.id)}">Status</label>
            <select id="qe-union-status-${escapeAttr(fam.id)}" data-qe-union-status class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
              ${unionStatusOptionsHtml(status)}
            </select>
            <div class="text-[11px] font-medium text-slate-600">Marriage date</div>
            ${qeDateControlsHtml('marr-' + fam.id, fam.marriageDate || '')}
            <label class="block text-[11px] font-medium text-slate-600 mb-1" for="qe-marr-place-${escapeAttr(fam.id)}">Marriage place</label>
            <input id="qe-marr-place-${escapeAttr(fam.id)}" data-qe-union-place type="text" autocomplete="off" value="${escapeAttr(fam.marriagePlace || '')}" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
            <div data-qe-divorce-fields class="${showEnd ? '' : 'hidden'} space-y-1.5">
              <div class="text-[11px] font-medium text-slate-600">End date</div>
              ${qeDateControlsHtml('div-' + fam.id, fam.divorceDate || '')}
              <label class="block text-[11px] font-medium text-slate-600 mb-1" for="qe-div-place-${escapeAttr(fam.id)}">End place</label>
              <input id="qe-div-place-${escapeAttr(fam.id)}" data-qe-divorce-place type="text" autocomplete="off" value="${escapeAttr(fam.divorcePlace || '')}" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
            </div>
            ${qeChildLinkageRowsHtml(fam)}
          </div>`;
      }).join('');
    }

    function qeChildLinkageRowsHtml(fam) {
      const kids = (fam.children || []).filter((c) => c && appState.persons[c.personId]);
      if (!kids.length) return '';
      return `
            <div class="space-y-2">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-600">Children</div>
              ${kids.map((c) => {
                const child = appState.persons[c.personId];
                const selId = 'qe-child-link-' + fam.id + '-' + child.id;
                return `
                <div class="flex items-center justify-between gap-2">
                  <label class="min-w-0 text-xs font-medium text-slate-900 truncate" for="${escapeAttr(selId)}">${escapeHtml(getDisplayNameWithMaiden(child))}</label>
                  <select id="${escapeAttr(selId)}" data-qe-linkage data-qe-linkage-fam="${escapeAttr(fam.id)}" data-qe-linkage-child="${escapeAttr(child.id)}" aria-label="Parent link type for ${escapeAttr(getDisplayName(child))}" class="shrink-0 max-w-[7.5rem] px-1.5 py-1 text-[11px] bg-white border border-stone-300 rounded-lg">
                    ${linkageOptionsHtml(c.linkage)}
                  </select>
                </div>`;
              }).join('')}
            </div>`;
    }

    function qeParentLinksHtml(person) {
      const blocks = [];
      Object.values(appState.families || {}).forEach((f) => {
        const selfChild = (f.children || []).find((c) => c && c.personId === person.id);
        if (!selfChild) return;
        const p1 = f.partner1Id && appState.persons[f.partner1Id];
        const p2 = f.partner2Id && appState.persons[f.partner2Id];
        const names = [p1, p2].filter(Boolean).map((p) => getDisplayNameWithMaiden(p));
        const label = names.length ? names.join(' and ') : 'Parents';
        const selId = 'qe-parent-link-' + f.id;
        blocks.push(`
          <div class="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3" data-qe-parent-fam="${escapeAttr(f.id)}">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-600">Parents</div>
            <div class="text-sm font-medium text-slate-900">${escapeHtml(label)}</div>
            <label class="block text-[11px] font-medium text-slate-600 mb-1" for="${escapeAttr(selId)}">Relationship</label>
            <select id="${escapeAttr(selId)}" data-qe-linkage data-qe-linkage-fam="${escapeAttr(f.id)}" data-qe-linkage-child="${escapeAttr(person.id)}" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
              ${linkageOptionsHtml(selfChild.linkage)}
            </select>
          </div>`);
      });
      return blocks.join('');
    }

    function normalizeLivingStatus(value) {
      if (value === 'deceased' || value === 'unknown' || value === 'living') return value;
      return 'living';
    }

    function syncLivingFields(root) {
      const scope = root || document;
      const raw = scope.querySelector('input[name="qeLiving"]:checked')?.value
        || scope.querySelector('[name="livingStatus"]')?.value
        || '';
      const deceased = raw === 'deceased';
      scope.querySelector('#qe-living-fields')?.classList.toggle('hidden', deceased);
      scope.querySelector('#qe-death-fields')?.classList.toggle('hidden', !deceased);
    }

    function qeSyncLivingUi() {
      syncLivingFields(document.getElementById('form-quick-edit') || document);
      syncLivingFields(document.getElementById('form-edit-person-profile') || document);
    }

    function snapshotEditorFields(root) {
      if (!root) return '';
      const rows = [];
      root.querySelectorAll('input, select, textarea').forEach((el) => {
        if (el.disabled && !el.name && !el.id) return;
        const key = el.name || el.id || el.getAttribute('data-qe-mode') || el.getAttribute('data-qe-date') || '';
        if (!key && el.type === 'hidden') return;
        if (el.type === 'radio' || el.type === 'checkbox') {
          rows.push(`${key}:${el.value}:${el.checked ? '1' : '0'}`);
        } else {
          rows.push(`${key}=${el.value == null ? '' : String(el.value)}`);
        }
      });
      return rows.join('\n');
    }

    let quickEditSnapshot = '';
    let inspectorEditSnapshot = '';
    let inspectorDirtyPersonId = null;
    let pendingInspectorCarry = null;
    let unsavedResolver = null;

    function quickEditIsDirty() {
      if (!quickEditIsOpen()) return false;
      const form = document.getElementById('form-quick-edit');
      if (!form || !quickEditSnapshot) return false;
      return snapshotEditorFields(form) !== quickEditSnapshot;
    }

    function inspectorEditIsDirty() {
      if (!uiState.inspectorOpen || uiState.inspectorTab !== 'edit') return false;
      const form = document.getElementById('form-edit-person-profile');
      if (!form || !inspectorEditSnapshot) return false;
      if (inspectorDirtyPersonId && inspectorDirtyPersonId !== appState.selectedPersonId) return false;
      return snapshotEditorFields(form) !== inspectorEditSnapshot;
    }

    function clearInspectorEditSnapshot() {
      inspectorEditSnapshot = '';
      inspectorDirtyPersonId = null;
    }

    function captureQuickEditSnapshot() {
      const form = document.getElementById('form-quick-edit');
      quickEditSnapshot = form ? snapshotEditorFields(form) : '';
    }

    function captureInspectorEditSnapshot(personId) {
      const form = document.getElementById('form-edit-person-profile');
      inspectorEditSnapshot = form ? snapshotEditorFields(form) : '';
      inspectorDirtyPersonId = personId || appState.selectedPersonId || null;
    }

    function settleUnsavedDialog(discard) {
      const modal = document.getElementById('modal-unsaved');
      if (modal) modal.classList.add('hidden');
      const resolve = unsavedResolver;
      unsavedResolver = null;
      if (resolve) resolve(Boolean(discard));
    }

    function confirmDiscardUnsaved() {
      if (unsavedResolver) return unsavedResolver.pending || Promise.resolve(false);
      const modal = document.getElementById('modal-unsaved');
      if (!modal) return Promise.resolve(true);
      applyI18n(modal);
      modal.classList.remove('hidden');
      const keep = document.getElementById('unsaved-keep');
      if (keep) {
        try { keep.focus(); } catch (e) {}
      }
      const pending = new Promise((resolve) => {
        unsavedResolver = (v) => resolve(v);
      });
      return pending;
    }

    function initUnsavedDialog() {
      const modal = document.getElementById('modal-unsaved');
      if (!modal || modal.dataset.unsavedReady) return;
      modal.dataset.unsavedReady = '1';
      document.getElementById('unsaved-discard')?.addEventListener('click', (e) => {
        e.preventDefault();
        settleUnsavedDialog(true);
      });
      const keep = (e) => {
        e.preventDefault();
        settleUnsavedDialog(false);
      };
      document.getElementById('unsaved-keep')?.addEventListener('click', keep);
      modal.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('[data-unsaved-keep]')) keep(e);
      });
    }

    function requestCloseQuickEdit() {
      if (!quickEditIsOpen()) return Promise.resolve(true);
      if (!quickEditIsDirty()) {
        closeQuickEditModal();
        return Promise.resolve(true);
      }
      return confirmDiscardUnsaved().then((discard) => {
        if (!discard) return false;
        closeQuickEditModal();
        return true;
      });
    }

    function inspectorAddWizardDirty() {
      return Boolean(uiState.addWizard && uiState.inspectorOpen && uiState.inspectorTab === 'add' && addWizardIsDirtyNow());
    }

    function requestLeaveInspectorEdit() {
      if (!inspectorEditIsDirty() && !inspectorAddWizardDirty()) {
        uiState.addWizard = null;
        return Promise.resolve(true);
      }
      return confirmDiscardUnsaved().then((discard) => {
        if (!discard) return false;
        clearInspectorEditSnapshot();
        uiState.addWizard = null;
        return true;
      });
    }

    function requestCloseInspector() {
      if (!inspectorEditIsDirty() && !inspectorAddWizardDirty()) {
        closeInspector();
        return Promise.resolve(true);
      }
      return requestLeaveInspectorEdit().then((ok) => {
        if (ok) closeInspector();
        return ok;
      });
    }

    function readQuickEditIdentity() {
      return {
        given: (document.getElementById('qe-given')?.value || ''),
        surname: (document.getElementById('qe-surname')?.value || ''),
        nickname: (document.getElementById('qe-nickname')?.value || ''),
        sex: document.querySelector('#form-quick-edit input[name="qeSex"]:checked')?.value || 'U',
        livingStatus: normalizeLivingStatus(document.querySelector('#form-quick-edit input[name="qeLiving"]:checked')?.value)
      };
    }

    function applyIdentityToInspectorForm(values) {
      const form = document.getElementById('form-edit-person-profile');
      if (!form || !values) return;
      const set = (sel, val) => {
        const el = form.querySelector(sel);
        if (el) el.value = val == null ? '' : val;
      };
      set('#insp-given, [name="given"]', values.given);
      set('#insp-surname, [name="surname"]', values.surname);
      set('#insp-nickname, [name="nickname"]', values.nickname);
      set('#insp-sex, [name="sex"]', values.sex || 'U');
      set('#insp-living-status, [name="livingStatus"]', normalizeLivingStatus(values.livingStatus));
      ['given', 'surname', 'nickname'].forEach((n) => refreshNameExtras(form, n));
      syncLivingFields(form);
    }

    async function openFullEditFromQuick() {
      const id = quickEditPersonId || appState.selectedPersonId;
      const values = readQuickEditIdentity();
      const dirty = quickEditIsDirty();
      // Transfer typed values without saving — a Save here would commit a
      // partial person (and an undo step) before the user finished dates,
      // unions, and Marathi in the full panel.
      closeQuickEditModal();
      if (!id) return;
      pendingInspectorCarry = dirty ? values : null;
      openInspector(id, 'edit');
    }

    function onPersonEditorChange(e) {
      const t = e.target;
      if (!t) return;
      if (t.name === 'qeLiving' || t.name === 'livingStatus') {
        syncLivingFields(t.closest('form') || document);
      }
      if (t.hasAttribute && t.hasAttribute('data-qe-union-status')) {
        const block = t.closest('[data-qe-union]');
        if (block) {
          const st = normalizeUnionStatus(t.value);
          const head = block.querySelector('[data-qe-union-heading]');
          if (head) head.textContent = unionSpouseHeading(st);
          block.querySelector('[data-qe-divorce-fields]')?.classList.toggle('hidden', !unionShowsDivorceFields(st));
        }
      }
      const dateBox = t.closest && t.closest('[data-qe-date]');
      if (dateBox) {
        if (t.hasAttribute('data-qe-mode')) qeSyncDateUi(dateBox);
        if (dateBox.getAttribute('data-qe-date') === 'birth') qeSyncBirthHidden();
      }
    }

    function fillInspectorVitalAndFamily(person) {
      if (!person) return;
      const form = document.getElementById('form-edit-person-profile');
      if (!form) return;
      const birt = (person.events || []).find((e) => e && e.type === 'BIRT') || {};
      const deat = (person.events || []).find((e) => e && e.type === 'DEAT') || {};
      const buri = (person.events || []).find((e) => e && e.type === 'BURI') || {};
      qeFillAffixSelect(document.getElementById('qe-prefix'), QE_PREFIX_OPTIONS, person.prefix || '');
      qeFillAffixSelect(document.getElementById('qe-suffix'), QE_SUFFIX_OPTIONS, person.suffix || '');
      const birthHost = document.getElementById('qe-birth-date');
      if (birthHost) birthHost.innerHTML = qeDateControlsHtml('birth', birt.date || '');
      const birthPlace = document.getElementById('qe-birth-place');
      if (birthPlace) birthPlace.value = birt.place || '';
      qeSyncBirthHidden();
      const email = document.getElementById('qe-email');
      if (email) email.value = (person.emails && person.emails[0]) || '';
      const deathHost = document.getElementById('qe-death-date');
      if (deathHost) deathHost.innerHTML = qeDateControlsHtml('death', deat.date || '');
      const deathPlace = document.getElementById('qe-death-place');
      if (deathPlace) deathPlace.value = deat.place || '';
      const deathCause = document.getElementById('qe-death-cause');
      if (deathCause) deathCause.value = deat.cause || '';
      const burial = document.getElementById('qe-burial-place');
      if (burial) burial.value = buri.place || '';
      const parentsEl = document.getElementById('qe-parents');
      if (parentsEl) parentsEl.innerHTML = qeParentLinksHtml(person);
      const spousesEl = document.getElementById('qe-spouses');
      if (spousesEl) spousesEl.innerHTML = qeSpouseBlockHtml(person);
      syncLivingFields(form);
    }

    function applyEditorVitalAndFamily(s, id, root) {
      const p = s.persons[id];
      if (!p || !root) return;
      const prefix = (root.querySelector('#qe-prefix')?.value || '').trim();
      const suffix = (root.querySelector('#qe-suffix')?.value || '').trim();
      p.prefix = prefix;
      p.suffix = suffix;
      if (!p.prefix) delete p.prefix;
      if (!p.suffix) delete p.suffix;
      qeSyncBirthHidden();
      const birthDate = qeReadDate('birth');
      const birthPlace = (root.querySelector('#qe-birth-place')?.value || '').trim();
      const email = (root.querySelector('#qe-email')?.value || '').trim().toLowerCase();
      const deathDate = qeReadDate('death');
      const deathPlace = (root.querySelector('#qe-death-place')?.value || '').trim();
      const deathCause = (root.querySelector('#qe-death-cause')?.value || '').trim();
      const burialPlace = (root.querySelector('#qe-burial-place')?.value || '').trim();
      const livingStatus = normalizeLivingStatus(
        root.querySelector('[name="livingStatus"]')?.value
        || root.querySelector('input[name="qeLiving"]:checked')?.value
      );
      const birt = qeEnsureEvent(p, 'BIRT');
      birt.date = birthDate;
      birt.place = birthPlace;
      qeClearEmptyEvent(p, 'BIRT');
      if (livingStatus !== 'deceased') {
        if (email) {
          p.emails = p.emails || [];
          if (!p.emails.some((em) => em.toLowerCase() === email)) p.emails.unshift(email);
          else p.emails = [email, ...p.emails.filter((em) => em.toLowerCase() !== email)];
        }
      } else {
        const deat = qeEnsureEvent(p, 'DEAT');
        deat.date = deathDate;
        deat.place = deathPlace;
        if (deathCause) deat.cause = deathCause; else delete deat.cause;
        if (burialPlace) {
          const buri = qeEnsureEvent(p, 'BURI');
          buri.place = burialPlace;
        } else {
          qeClearEmptyEvent(p, 'BURI');
        }
        qeClearEmptyEvent(p, 'DEAT');
      }
      const unions = [...root.querySelectorAll('[data-qe-union]')].map((block) => {
        const famId = block.getAttribute('data-qe-union');
        const status = normalizeUnionStatus(block.querySelector('[data-qe-union-status]')?.value);
        return {
          id: famId,
          status,
          marriageDate: qeReadDate('marr-' + famId),
          marriagePlace: (block.querySelector('[data-qe-union-place]')?.value || '').trim(),
          divorceDate: qeReadDate('div-' + famId),
          divorcePlace: (block.querySelector('[data-qe-divorce-place]')?.value || '').trim()
        };
      });
      unions.forEach((row) => {
        const fam = s.families[row.id];
        if (!fam) return;
        fam.status = row.status;
        fam.marriageDate = row.marriageDate;
        fam.marriagePlace = row.marriagePlace;
        if (unionShowsDivorceFields(row.status)) {
          fam.divorceDate = row.divorceDate;
          fam.divorcePlace = row.divorcePlace;
        }
      });
      const linkages = [...root.querySelectorAll('[data-qe-linkage]')].map((el) => ({
        famId: el.getAttribute('data-qe-linkage-fam'),
        childId: el.getAttribute('data-qe-linkage-child'),
        linkage: normalizeLinkage(el.value)
      }));
      linkages.forEach((row) => {
        const family = s.families[row.famId];
        if (!family || !row.childId) return;
        family.children = family.children || [];
        const rec = family.children.find((c) => c.personId === row.childId);
        if (rec) rec.linkage = row.linkage;
        else family.children.push({ personId: row.childId, linkage: row.linkage });
      });
    }

    function qeSyncBirthHidden() {
      const hidden = document.getElementById('qe-birth-date-hidden');
      if (hidden) hidden.value = qeReadDate('birth');
    }

    function qeEnsureEvent(person, type) {
      person.events = person.events || [];
      let ev = person.events.find((item) => item && item.type === type);
      if (!ev) {
        ev = { id: generateId('ev'), type, date: '', place: '' };
        person.events.push(ev);
      }
      return ev;
    }

    function qeClearEmptyEvent(person, type) {
      if (!person.events) return;
      const ev = person.events.find((item) => item && item.type === type);
      if (!ev) return;
      const hasHindu = ev.tithi || ev.paksha || ev.masa;
      if (!ev.date && !ev.place && !ev.cause && !hasHindu) {
        person.events = person.events.filter((item) => item !== ev);
      }
    }

    function fillQuickEditForm(person) {
      document.getElementById('qe-name-heading').textContent = getDisplayNameWithMaiden(person);
      qeSetAvatar(person);
      const sex = person.sex === 'M' || person.sex === 'F' ? person.sex : 'U';
      document.querySelectorAll('#form-quick-edit input[name="qeSex"]').forEach((el) => { el.checked = el.value === sex; });
      document.getElementById('qe-given').value = person.given || '';
      document.getElementById('qe-surname').value = person.surname || '';
      const nick = document.getElementById('qe-nickname');
      if (nick) nick.value = person.nickname || '';
      const living = normalizeLivingStatus(person.livingStatus);
      document.querySelectorAll('#form-quick-edit input[name="qeLiving"]').forEach((el) => { el.checked = el.value === living; });
    }

    function setQuickEditEditable(editable) {
      const form = document.getElementById('form-quick-edit');
      if (!form) return;
      form.querySelectorAll('input, select, textarea').forEach((el) => { el.disabled = !editable; });
      const save = document.getElementById('btn-qe-save') || document.getElementById('btn-qe-ok');
      if (save) save.classList.toggle('hidden', !editable);
    }

    function openQuickEditModal(personId) {
      const id = personId || appState.selectedPersonId;
      const person = id && appState.persons[id];
      const modal = document.getElementById('modal-quick-edit');
      if (!person || !modal) return;
      appState.selectedPersonId = id;
      quickEditPersonId = id;
      fillQuickEditForm(person);
      const editable = canEditTree();
      setQuickEditEditable(editable);
      const scroller = document.querySelector('#form-quick-edit .overflow-y-auto');
      if (scroller) scroller.scrollTop = 0;
      modal.classList.remove('hidden');
      applyI18n(modal);
      captureQuickEditSnapshot();
      applyEditLockUi();
      const focusEl = document.getElementById('qe-given');
      if (focusEl && editable) {
        try { focusEl.focus(); } catch (err) {}
      }
    }

    function closeQuickEditModal() {
      const modal = document.getElementById('modal-quick-edit');
      if (unsavedResolver) settleUnsavedDialog(false);
      if (!modal || modal.classList.contains('hidden')) {
        quickEditPersonId = null;
        quickEditSnapshot = '';
        return;
      }
      modal.classList.add('hidden');
      quickEditPersonId = null;
      quickEditSnapshot = '';
      applyEditLockUi();
    }

    function saveQuickEdit() {
      if (!canEditTree()) return;
      const id = quickEditPersonId || appState.selectedPersonId;
      if (!id || !appState.persons[id]) return;
      const given = (document.getElementById('qe-given')?.value || '').trim();
      const surname = (document.getElementById('qe-surname')?.value || '').trim();
      const nickname = (document.getElementById('qe-nickname')?.value || '').trim();
      const sex = document.querySelector('#form-quick-edit input[name="qeSex"]:checked')?.value || 'U';
      const livingStatus = normalizeLivingStatus(document.querySelector('#form-quick-edit input[name="qeLiving"]:checked')?.value);
      commitMutation('Updated profile', (s) => {
        const p = s.persons[id];
        if (!p) return;
        p.given = given;
        p.surname = surname;
        p.nickname = nickname;
        if (!p.nickname) delete p.nickname;
        p.sex = sex;
        p.livingStatus = livingStatus;
        applyAutoMarathiNames(p);
      });
      closeQuickEditModal();
      renderAll();
    }

    function qeInviteToSite() {
      if (!canEditTree()) return;
      const id = quickEditPersonId || appState.selectedPersonId;
      const person = id && appState.persons[id];
      const newEmail = (document.getElementById('qe-email')?.value || '').trim().toLowerCase();
      if (!person) return;
      if (!newEmail) { showToast('Enter an email address first.'); return; }
      const manage = canManageAccess();
      const emailRole = manage ? 'view' : null;
      const summary = manage
        ? `Linked Google user ${newEmail} (${emailRole})`
        : `Added email ${newEmail} (sign-in access is granted only by the Super Admin)`;
      commitMutation(summary, (s) => {
        const p = s.persons[id];
        if (!p) return;
        p.emails = p.emails || [];
        if (!p.emails.some((em) => em.toLowerCase() === newEmail)) p.emails.push(newEmail);
        if (!canManageAccess(s)) return;
        const perms = s.accessControl.permissions || [];
        const existing = perms.find((pm) => pm.email.toLowerCase() === newEmail);
        if (existing) {
          if (existing.role !== 'super_admin') existing.role = emailRole;
          existing.personId = p.id;
        } else {
          perms.push({
            id: generateId('perm'),
            email: newEmail,
            personId: p.id,
            role: isSuperAdminEmail(newEmail, s) ? 'super_admin' : emailRole,
            note: `Tree Member (${getDisplayName(p)})`,
            updatedAt: new Date().toISOString().slice(0, 10)
          });
        }
      }, manage ? 'Access Control' : 'Tree');
      const invite = openTreeInviteCompose({
        to: newEmail,
        inviteeFirstName: (document.getElementById('qe-given')?.value || person.given || '').trim(),
        inviterName: getInviterDisplayName(),
        siteTitle: getSiteTitle(),
        appUrl: location.origin
      });
      showToast(invite.usedGmail
        ? 'Email saved. A Gmail draft opened in a new tab; nothing was sent automatically.'
        : 'Email saved. A mail draft opened; nothing was sent automatically.');
    }

    function buildTreeInviteMessage({ siteTitle, inviteeFirstName, inviterName, appUrl } = {}) {
      const title = String(siteTitle || getSiteTitle() || '').trim() || 'Family Tree';
      const inviter = String(inviterName || getInviterDisplayName() || '').trim() || 'A family member';
      const first = String(inviteeFirstName || '').trim();
      const url = String(appUrl || (typeof location !== 'undefined' ? location.origin : '') || '').trim();
      const subject = 'Join our family tree on ' + title;
      const greeting = first ? ('Dear ' + first + ',') : 'Hello,';
      const body = [
        greeting,
        '',
        inviter + ' has invited you to view and contribute to our family tree on ' + title + '.',
        '',
        'Open this link to get started:',
        url,
        '',
        'Sign in with Google using the email address this invitation was sent to. If you cannot sign in, ask the person who invited you to confirm that your email is on the access list.',
        '',
        inviter
      ].join('\n');
      return { subject, body, title, inviter, inviteeFirstName: first, appUrl: url };
    }
    function buildGmailComposeUrl(to, subject, body) {
      const parts = ['view=cm', 'fs=1'];
      if (to) parts.push('to=' + encodeURIComponent(to));
      parts.push('su=' + encodeURIComponent(subject || ''));
      parts.push('body=' + encodeURIComponent(body || ''));
      return 'https://mail.google.com/mail/?' + parts.join('&');
    }
    function openTreeInviteCompose({ to, inviteeFirstName, inviterName, siteTitle, appUrl } = {}) {
      const msg = buildTreeInviteMessage({
        siteTitle: siteTitle || getSiteTitle(),
        inviteeFirstName,
        inviterName: inviterName || getInviterDisplayName(),
        appUrl: appUrl || (typeof location !== 'undefined' ? location.origin : '')
      });
      const gmailUrl = buildGmailComposeUrl(to, msg.subject, msg.body);
      const mailtoUrl = 'mailto:' + encodeURIComponent(to || '') + '?subject=' + encodeURIComponent(msg.subject) + '&body=' + encodeURIComponent(msg.body);
      let opened = null;
      try {
        opened = window.open(gmailUrl, '_blank', 'noopener,noreferrer');
      } catch (err) {
        opened = null;
      }
      if (!opened) {
        const link = document.createElement('a');
        link.href = mailtoUrl;
        link.rel = 'noopener';
        link.target = '_blank';
        link.click();
      }
      return { ...msg, to: to || '', gmailUrl, mailtoUrl, usedGmail: Boolean(opened) };
    }

    function initQuickEdit() {
      initUnsavedDialog();
      const modal = document.getElementById('modal-quick-edit');
      const form = document.getElementById('form-quick-edit');
      if (!modal || !form || modal.dataset.qeReady) return;
      modal.dataset.qeReady = '1';
      modal.addEventListener('click', (e) => {
        if (e.target.closest && e.target.closest('[data-qe-cancel]')) {
          e.preventDefault();
          requestCloseQuickEdit();
        }
      });
      document.getElementById('btn-qe-close')?.addEventListener('click', (e) => {
        e.preventDefault();
        requestCloseQuickEdit();
      });
      document.getElementById('btn-qe-more')?.addEventListener('click', (e) => {
        e.preventDefault();
        openFullEditFromQuick();
      });
      document.addEventListener('click', (e) => {
        const invite = e.target && e.target.closest && e.target.closest('#btn-qe-invite');
        if (!invite) return;
        e.preventDefault();
        qeInviteToSite();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        saveQuickEdit();
      });
      form.addEventListener('change', onPersonEditorChange);
      document.getElementById('inspector-body')?.addEventListener('change', onPersonEditorChange);
    }

    function computeAgeYears(birthDateStr, targetDateStr = null) {
      const b = parseFlexibleDateParts(birthDateStr);
      if (!b || !b.year) return null;

      let t = targetDateStr ? parseFlexibleDateParts(targetDateStr) : null;
      if (!t) {
        const now = new Date();
        t = { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
      }
      if (!t || !t.year || t.year < b.year) return null;

      let age = t.year - b.year;
      if (b.month !== null && t.month !== null) {
        if (t.month < b.month || (t.month === b.month && b.day !== null && t.day !== null && t.day < b.day)) {
          age -= 1;
        }
      }
      return age >= 0 ? age : null;
    }

    function extractYearLabel(dateStr) {
      if (!dateStr) return '';
      const parts = parseFlexibleDateParts(dateStr);
      if (!parts) {
        const raw = typeof dateStr === 'object' ? (dateStr.original || dateStr.start || '') : String(dateStr);
        return raw;
      }
      if (parts.qualifier === 'BET' && parts.rangeStart && parts.rangeEnd && parts.rangeStart.year && parts.rangeEnd.year) {
        return `${parts.rangeStart.year}–${parts.rangeEnd.year}`;
      }
      if (!parts.year) {
        const raw = typeof dateStr === 'object' ? (dateStr.original || dateStr.start || '') : String(dateStr);
        return raw;
      }
      if (parts.qualifier === 'ABT') return `c. ${parts.year}`;
      if (parts.qualifier === 'BEF') return `<${parts.year}`;
      if (parts.qualifier === 'AFT') return `>${parts.year}`;
      return String(parts.year);
    }

    const TOAST_BANNER_CLASS = 'hidden fixed bottom-14 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-xs font-medium px-4 py-2 rounded-full shadow-lg z-50 max-w-[calc(100vw-24px)]';
    function showToast(msg) {
      const banner = document.getElementById('toast-banner');
      if (!banner) return;
      banner.replaceChildren();
      banner.className = TOAST_BANNER_CLASS;
      banner.textContent = msg;
      banner.classList.remove('hidden');
      clearTimeout(banner._timer);
      banner._timer = setTimeout(() => {
        banner.classList.add('hidden');
      }, 4000);
    }

    function setCloudSyncIndicator(status, label) {
      const pill = document.getElementById('cloud-sync-pill');
      const dot = document.getElementById('cloud-sync-dot');
      const text = document.getElementById('cloud-sync-text');
      if (!pill || !dot || !text) return;
      text.textContent = label;
      if (status === 'syncing') {
        pill.className = 'hidden lg:flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10.5px] font-semibold text-amber-800 shrink-0';
        dot.className = 'w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse';
      } else if (status === 'offline') {
        pill.className = 'hidden lg:flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-[10.5px] font-semibold text-slate-700 shrink-0';
        dot.className = 'w-1.5 h-1.5 rounded-full bg-slate-500';
      } else {
        pill.className = 'hidden lg:flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10.5px] font-semibold text-emerald-800 shrink-0';
        dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500';
      }
    }

    /* =====================================================================
     * 2. BLANK INITIAL ARCHIVE STATE (ZERO HARDCODED DATA OR EMAILS)
     * ===================================================================== */
    function createBlankDataset() {
      return {
        tree: {
          id: getDefaultTreeId(),
          title: getSiteTitle(),
          revision: 1
        },
        superAdminEmail: '',
        loggedInEmail: '',
        centralPersonId: null,
        selectedPersonId: null,
        changeSequence: 0,
        changeEvents: [],
        accessControl: {
          activeSessionRole: 'guest',
          permissions: [],
          auditLog: []
        },
        persons: {},
        families: {}
      };
    }

    /* =====================================================================
     * 3. STATE NORMALIZATION, AUTO-SYNC TREE EMAILS & ROLE RESOLUTION
     * ===================================================================== */
    function getStoredSuperAdminEmail(stateObj = appState) {
      if (stateObj && stateObj.superAdminEmail) return String(stateObj.superAdminEmail).trim().toLowerCase();
      const superPerm = (stateObj && stateObj.accessControl?.permissions || []).find(pm => pm.role === 'super_admin' && pm.email);
      if (superPerm) return String(superPerm.email).trim().toLowerCase();
      return getConfiguredSuperAdminEmail();
    }

    function isSuperAdminEmail(email, stateObj = appState) {
      const clean = (email || '').trim().toLowerCase();
      const storedSuper = getStoredSuperAdminEmail(stateObj);
      return Boolean(clean && storedSuper && clean === storedSuper);
    }

    function syncTreeEmailsWithPermissions(s) {
      s.accessControl = s.accessControl || { activeSessionRole: 'guest', permissions: [], auditLog: [] };
      s.accessControl.permissions = s.accessControl.permissions || [];

      const perms = s.accessControl.permissions;
      const storedSuper = getStoredSuperAdminEmail(s);

      if (storedSuper) {
        s.superAdminEmail = storedSuper;
        const existingIdx = perms.findIndex(pm => (pm.email || '').toLowerCase() === storedSuper);
        if (existingIdx === -1) {
          perms.unshift({
            id: 'perm_super_admin',
            email: storedSuper,
            personId: findPersonByEmailInState(s, storedSuper)?.id || null,
            role: 'super_admin',
            note: 'Super Admin & Archive Owner',
            updatedAt: new Date().toISOString().slice(0, 10)
          });
        } else {
          perms[existingIdx].role = 'super_admin';
          perms[existingIdx].email = storedSuper;
        }
      }

      // Person emails are contact details only. Sign-in access is granted
      // separately by the Super Admin (View by default, never auto-Edit).
    }

    function findPersonByEmailInState(stateObj, email) {
      const clean = (email || '').trim().toLowerCase();
      if (!clean || !stateObj || !stateObj.persons) return null;
      return Object.values(stateObj.persons).find(p =>
        (p.emails || []).some(em => normEmail(em) === clean)
      ) || null;
    }

    function normalizeAppState(rawState) {
      const s = rawState || createBlankDataset();
      s.tree = s.tree || { id: getDefaultTreeId(), title: getSiteTitle(), revision: 1 };
      s.persons = s.persons || {};
      s.families = s.families || {};

      Object.values(s.persons).forEach(p => {
        if (!Array.isArray(p.emails)) p.emails = p.email ? [p.email] : [];
        if (!Array.isArray(p.events)) p.events = [];
        if (!Array.isArray(p.assertions)) p.assertions = [];
        if (!Array.isArray(p.customTags)) p.customTags = [];
        if (!Array.isArray(p.media)) p.media = [];
        applyAutoMarathiNames(p);
        compactMrAuto(p);
      });
      Object.values(s.families).forEach(f => {
        if (f && !Array.isArray(f.children)) f.children = [];
      });

      syncTreeEmailsWithPermissions(s);

      if (!Array.isArray(s.accessControl.auditLog)) s.accessControl.auditLog = [];
      if (!Array.isArray(s.changeEvents)) s.changeEvents = [];
      if (typeof s.changeSequence !== 'number') s.changeSequence = s.changeEvents.length;

      return s;
    }

    let appState = normalizeAppState(createBlankDataset());
    let undoStack = [];
    let redoStack = [];
    let firestoreAccessDenied = false;

    let sessionAuth = {
      email: '',
      displayName: '',
      photoURL: '',
      isAuthenticated: false
    };

    let uiState = {
      viewMode: 'canvas',
      inspectorOpen: false,
      inspectorTab: 'profile', // 'profile' | 'edit' | 'add'
      accordions: {
        photos: false,
        bio: false,
        family: false,
        facts: true
      },
      showPhotoAddForm: false,
      showFactAddForm: false,
      showAssertionAddForm: false,
      editingFactItem: null,
      generationDepth: 5,
      collapsedAncestorIds: new Set(),
      panX: 36,
      panY: 36,
      zoom: 1,
      isDragging: false,
      dragStartX: 0,
      dragStartY: 0,
      highlightedKinship: null,
      // Focus (accordion) view: only the focused person's line is expanded.
      focusMode: true,
      focusPersonId: null,
      // Edit panel: which click-to-edit sections are open (remembered between renders).
      editSections: { ...DEFAULT_EDIT_SECTIONS_OPEN },
      // Add-person wizard in the Add tab (null when not adding).
      addWizard: null
    };
    // Screenshot mode was removed. Drop leftover flags so a restored uiState
    // object can never keep the tree in a redacted state.
    delete uiState.privacyMode;
    delete uiState.revealLivingInInspector;

    const VIEW_MODE_STORAGE_KEY = 'osr_tree_view_mode';      // 'focus' | 'full'
    const FOCUS_PERSON_STORAGE_KEY = 'osr_tree_focus_person';
    try {
      const savedMode = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (savedMode === 'full') uiState.focusMode = false;
      uiState.focusPersonId = localStorage.getItem(FOCUS_PERSON_STORAGE_KEY) || null;
    } catch (e) { /* storage unavailable (private mode): defaults apply */ }

    function saveViewPrefs() {
      try {
        localStorage.setItem(VIEW_MODE_STORAGE_KEY, uiState.focusMode ? 'focus' : 'full');
        if (uiState.focusPersonId) localStorage.setItem(FOCUS_PERSON_STORAGE_KEY, uiState.focusPersonId);
      } catch (e) {}
    }

    function getActiveUserEmail() {
      if (firebaseUser && firebaseUser.email) {
        return firebaseUser.email.trim().toLowerCase();
      }
      if (sessionAuth.isAuthenticated && sessionAuth.email) {
        return sessionAuth.email.trim().toLowerCase();
      }
      return '';
    }

    function getEffectiveSessionRole() {
      if (guestSession.active) return 'guest';
      const email = getActiveUserEmail();
      if (!email || !firebaseUser) return 'signed_out';
      if (firestoreAccessDenied) return 'unauthorized';
      if (isSuperAdminEmail(email)) return 'super_admin';

      const perm = (appState.accessControl?.permissions || []).find(
        pm => (pm.email || '').toLowerCase() === email
      );
      if (perm) {
        if (perm.role === 'super_admin' || perm.role === 'admin') return 'admin';
        if (perm.role === 'edit') return 'edit';
        return 'view';
      }

      // A person email on the tree is not enough for Edit or even View:
      // only the Super Admin can put an address on the access lists.
      return 'unauthorized';
    }

    function isAuthorizedViewer() {
      if (guestSession.active) return true;
      if (!firebaseUser || !firebaseUser.email) return false;
      const role = getEffectiveSessionRole();
      return role === 'super_admin' || role === 'admin' || role === 'edit' || role === 'view';
    }

    function canEditTree() {
      if (guestSession.active) return false;
      if (!firebaseUser || !firebaseUser.email) return false;
      const role = getEffectiveSessionRole();
      return role === 'super_admin' || role === 'admin' || role === 'edit';
    }

    function readMainPayloadJson(mainData) {
      if (!mainData) return null;
      if (typeof mainData.payloadJson === 'string') return mainData.payloadJson;
      return null;
    }
    function prepareMainFields(baseMeta, json, _storedMain) {
      const reserved = reservedSizeForFields(baseMeta, 'payloadJson', getArchiveDocPath());
      const fit = jsonFitsInDoc(json, reserved);
      return { fields: { ...baseMeta, payloadJson: json }, total: fit.total, rulesOk: fit.rulesOk, ok: fit.ok, compressed: false };
    }

    let addBarHoverId = null;
    let addBarHideTimer = null;
    function isMouseLikePointer(e) {
      const t = e.pointerType;
      if (t) return t === 'mouse' || t === 'pen';
      return e.type === 'mouseover' || e.type === 'mouseout';
    }
    function clearAddBarOpen() {
      addBarHoverId = null;
      document.querySelectorAll('.person-card.add-bar-open').forEach((el) => el.classList.remove('add-bar-open'));
    }
    function openAddBarOnCard(card) {
      if (addBarHideTimer) {
        clearTimeout(addBarHideTimer);
        addBarHideTimer = null;
      }
      if (!card || !canEditTree() || !card.querySelector('.canvas-add-bar')) return;
      const id = card.dataset.personCard;
      if (addBarHoverId === id && card.classList.contains('add-bar-open')) return;
      document.querySelectorAll('.person-card.add-bar-open').forEach((el) => {
        if (el !== card) el.classList.remove('add-bar-open');
      });
      addBarHoverId = id || null;
      card.classList.add('add-bar-open');
    }
    function scheduleHideAddBar() {
      if (addBarHideTimer) clearTimeout(addBarHideTimer);
      addBarHideTimer = setTimeout(() => {
        addBarHideTimer = null;
        clearAddBarOpen();
      }, 180);
    }

    function canAccessAdminPanel() {
      if (guestSession.active) return false;
      if (!firebaseUser || !firebaseUser.email) return false;
      const role = getEffectiveSessionRole();
      return role === 'super_admin' || role === 'admin';
    }


    function yearFromPersonEvent(person, type) {
      const ev = (person && person.events || []).find(e => e && e.type === type && e.date);
      if (!ev) return null;
      if (typeof parseFlexibleDateParts === 'function') {
        const parsed = parseFlexibleDateParts(ev.date);
        if (parsed && parsed.year) return Number(parsed.year);
      }
      const m = String(ev.date).match(/\b((?:1[5-9]|20)\d{2})\b/);
      return m ? Number(m[1]) : null;
    }

    function normalizePersonName(text) {
      return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function personFullName(person) {
      if (!person) return '';
      return `${person.given || ''} ${person.surname || ''}`.trim() || 'Unnamed individual';
    }

    function personNameKey(person) {
      return normalizePersonName(collectNameSearchTexts(person).join(' '));
    }

    function parentIdsOf(personId, families) {
      const ids = [];
      Object.values(families || {}).forEach(fam => {
        const kids = fam && fam.children || [];
        const hit = kids.some(c => (c && (c.personId || c)) === personId);
        if (!hit) return;
        if (fam.partner1Id) ids.push(fam.partner1Id);
        if (fam.partner2Id) ids.push(fam.partner2Id);
      });
      return [...new Set(ids)].sort();
    }

    function arePartners(personA, personB, families) {
      return Object.values(families || {}).some(fam => {
        const ids = [fam.partner1Id, fam.partner2Id];
        return ids.includes(personA) && ids.includes(personB);
      });
    }

    function scoreDuplicatePair(a, b, families) {
      if (!a || !b || a.id === b.id) return 0;
      const na = personNameKey(a);
      const nb = personNameKey(b);
      if (!na || !nb) return 0;
      let score = 0;
      if (na === nb) score += 40;
      else if (na.includes(nb) || nb.includes(na)) score += 24;
      else {
        const ta = new Set(na.split(' ').filter(t => t.length > 1));
        const tb = new Set(nb.split(' ').filter(t => t.length > 1));
        const inter = [...ta].filter(t => tb.has(t));
        if (!inter.length) return 0;
        score += inter.length >= 2 ? 32 : 10;
      }
      const byA = yearFromPersonEvent(a, 'BIRT');
      const byB = yearFromPersonEvent(b, 'BIRT');
      if (byA && byB) {
        const d = Math.abs(byA - byB);
        if (d === 0) score += 25;
        else if (d <= 1) score += 15;
        else if (d <= 3) score += 6;
        else if (d > 15) score -= 20;
      }
      const dyA = yearFromPersonEvent(a, 'DEAT');
      const dyB = yearFromPersonEvent(b, 'DEAT');
      if (dyA && dyB) {
        const d = Math.abs(dyA - dyB);
        if (d === 0) score += 12;
        else if (d > 15) score -= 10;
      }
      const pa = parentIdsOf(a.id, families);
      const pb = parentIdsOf(b.id, families);
      if (pa.length && pb.length) {
        const shared = pa.filter(id => pb.includes(id));
        if (shared.length && pa.join(',') === pb.join(',')) score += 25;
        else if (shared.length) score += 12;
      }
      if (a.sex && b.sex && a.sex !== 'U' && b.sex !== 'U' && a.sex !== b.sex) score -= 8;
      return score;
    }

    const DUPLICATE_SCORE_MIN = 55;

    function findDuplicatePairs(stateObj, minScore) {
      const floor = typeof minScore === 'number' ? minScore : DUPLICATE_SCORE_MIN;
      const persons = Object.values((stateObj || appState).persons || {});
      const families = (stateObj || appState).families || {};
      const pairs = [];
      for (let i = 0; i < persons.length; i++) {
        for (let j = i + 1; j < persons.length; j++) {
          const score = scoreDuplicatePair(persons[i], persons[j], families);
          if (score >= floor) {
            pairs.push({
              a: persons[i].id,
              b: persons[j].id,
              score,
              partners: arePartners(persons[i].id, persons[j].id, families)
            });
          }
        }
      }
      pairs.sort((x, y) => y.score - x.score || String(x.a).localeCompare(String(y.a)));
      return pairs;
    }

    function eventDedupeKey(ev) {
      return `${ev && ev.type || ''}|${ev && ev.date || ''}|${ev && ev.place || ''}`;
    }

    function mergePeopleIntoState(stateObj, primaryId, secondaryId, opts) {
      const state = stateObj || appState;
      const primary = state.persons && state.persons[primaryId];
      const secondary = state.persons && state.persons[secondaryId];
      if (!primary || !secondary) return { ok: false, error: 'Both people must still exist.' };
      if (primaryId === secondaryId) return { ok: false, error: 'Cannot merge a person with themselves.' };
      if (arePartners(primaryId, secondaryId, state.families)) {
        return { ok: false, error: 'These two people are partners in a union. Unlink that relationship before merging.' };
      }
      const choices = (opts && opts.fields) || {};
      const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
      const pick = (field, a, b) => {
        if (choices[field] === 'secondary') return b;
        if (choices[field] === 'primary') return a;
        return isEmpty(a) ? b : a;
      };
      const scalarFields = ['given', 'surname', 'altName', 'nickname', 'prefix', 'suffix', 'sex', 'livingStatus', 'bio', 'photoUrl', 'village'];
      scalarFields.forEach(field => { primary[field] = pick(field, primary[field], secondary[field]); });
      mergeMarathiNameFields(primary, secondary, {
        givenMr: choices.givenMr,
        surnameMr: choices.surnameMr,
        altNameMr: choices.altNameMr,
        nicknameMr: choices.nicknameMr
      });
      compactMrAuto(primary);
      const emails = [...new Set([...(primary.emails || []), ...(secondary.emails || [])]
        .map(e => String(e || '').trim().toLowerCase()).filter(Boolean))];
      primary.emails = emails;
      const events = [...(primary.events || [])];
      const seenEv = new Set(events.map(eventDedupeKey));
      (secondary.events || []).forEach(ev => {
        const key = eventDedupeKey(ev);
        if (seenEv.has(key)) return;
        seenEv.add(key);
        events.push({ ...ev, id: ev.id || ('ev_mrg_' + Math.random().toString(36).slice(2, 8)) });
      });
      primary.events = events;
      const media = [...(primary.media || [])];
      const mediaKeys = new Set(media.map(m => m && (m.id || m.url || JSON.stringify(m))));
      (secondary.media || []).forEach(item => {
        const key = item && (item.id || item.url || JSON.stringify(item));
        if (mediaKeys.has(key)) return;
        mediaKeys.add(key);
        media.push(item);
      });
      primary.media = media;
      const assertions = [...(primary.assertions || []), ...(secondary.assertions || [])];
      primary.assertions = assertions;
      if (secondary.customTags && typeof secondary.customTags === 'object') {
        primary.customTags = { ...(secondary.customTags || {}), ...(primary.customTags || {}) };
      }
      Object.values(state.families || {}).forEach(fam => {
        if (!fam) return;
        if (fam.partner1Id === secondaryId) fam.partner1Id = primaryId;
        if (fam.partner2Id === secondaryId) fam.partner2Id = primaryId;
        if (!Array.isArray(fam.children)) return;
        const hasPrimary = fam.children.some(c => (c && (c.personId || c)) === primaryId);
        fam.children = fam.children.map(c => {
          const id = c && (c.personId || c);
          if (id !== secondaryId) return c;
          if (hasPrimary) return null;
          if (c && typeof c === 'object') return { ...c, personId: primaryId };
          return { personId: primaryId, linkage: 'biological' };
        }).filter(Boolean);
      });
      ((state.accessControl && state.accessControl.permissions) || []).forEach(pm => {
        if (pm && pm.personId === secondaryId) pm.personId = primaryId;
      });
      if (state.centralPersonId === secondaryId) state.centralPersonId = primaryId;
      if (state.selectedPersonId === secondaryId) state.selectedPersonId = primaryId;
      delete state.persons[secondaryId];
      return { ok: true, primaryId, secondaryId };
    }


    /* ---- Family-link tidy -------------------------------------------------
     * Two leftovers make a person look unrelated to their own half-sibling:
     *  - an unedited "Partner" placeholder (made by +Spouse and never renamed), and
     *  - a child left on a one-parent family while the real couple's union has no
     *    children (for example after the duplicate parent was removed).
     * planFamilyLinkTidy only reads; applyFamilyLinkTidy changes a state copy. */
    function isUneditedPartnerPlaceholder(state, pid) {
      const p = state && state.persons && state.persons[pid];
      if (!p || p.given !== 'Partner' || state.centralPersonId === pid) return false;
      const empty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length)
        || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
      const fields = ['givenMr', 'nickname', 'nicknameMr', 'prefix', 'suffix', 'village', 'bio', 'photoUrl', 'emails', 'media', 'events', 'assertions', 'customTags'];
      if (!fields.every(f => empty(p[f]))) return false;
      return !((state.accessControl && state.accessControl.permissions) || []).some(pm => pm && pm.personId === pid);
    }

    function planFamilyLinkTidy(state) {
      const st = state || appState;
      const persons = st.persons || {};
      const fams = st.families || {};
      const real = (id) => Boolean(id && persons[id] && !isUneditedPartnerPlaceholder(st, id));
      const other = (f, id) => (f.partner1Id === id ? f.partner2Id : f.partner1Id);
      const moves = [];
      Object.values(fams).forEach(f => {
        if (!f || !(f.children || []).length) return;
        const keep = [f.partner1Id, f.partner2Id].filter(real);
        if (keep.length !== 1) return;
        const x = keep[0];
        const unions = Object.values(fams).filter(u => u && u.id !== f.id && !(u.children || []).length
          && (u.partner1Id === x || u.partner2Id === x) && real(other(u, x)));
        const spouses = [...new Set(unions.map(u => other(u, x)))];
        if (spouses.length !== 1) return;
        moves.push({ from: f.id, to: unions[0].id, parentId: x, spouseId: spouses[0], kids: f.children.length });
      });
      // A placeholder is removable when nothing but childless unions refer to it,
      // once the planned moves have emptied the one-parent families.
      const movedFrom = new Set(moves.map(m => m.from));
      const placeholders = Object.keys(persons).filter(id => isUneditedPartnerPlaceholder(st, id)
        && Object.values(fams).every(f => !f || (f.partner1Id !== id && f.partner2Id !== id)
          || !(f.children || []).length || movedFrom.has(f.id)));
      return { moves, placeholders };
    }

    function applyFamilyLinkTidy(state) {
      const plan = planFamilyLinkTidy(state);
      plan.moves.forEach(m => {
        const from = state.families[m.from];
        const to = state.families[m.to];
        if (!from || !to) return;
        to.children = to.children || [];
        (from.children || []).forEach(c => {
          const id = c && (c.personId || c);
          if (!to.children.some(t => (t && (t.personId || t)) === id)) to.children.push(c);
        });
        ['marriageDate', 'marriagePlace'].forEach(k => { if (!to[k] && from[k]) to[k] = from[k]; });
        delete state.families[m.from];
      });
      plan.placeholders.forEach(id => {
        delete state.persons[id];
        Object.keys(state.families).forEach(fid => {
          const f = state.families[fid];
          if (f.partner1Id === id) f.partner1Id = null;
          if (f.partner2Id === id) f.partner2Id = null;
          if (!(f.children || []).length && !(f.partner1Id && f.partner2Id)) delete state.families[fid];
        });
      });
      return plan;
    }

    function describeFamilyLinkTidy(plan, state) {
      const st = state || appState;
      const nm = (id) => (st.persons[id] ? getDisplayName(st.persons[id]) : 'someone');
      const lines = [];
      plan.moves.forEach(m => lines.push(`- Put ${m.kids === 1 ? 'the child' : m.kids + ' children'} of ${nm(m.parentId)} under the union with ${nm(m.spouseId)}, so both parents are linked.`));
      plan.placeholders.forEach(id => lines.push(`- Remove the empty placeholder "${nm(id)}".`));
      return lines;
    }

    function runFamilyLinkTidy() {
      if (!canRunMergeTool()) {
        showToast('Sign in with an Editor or Admin account to tidy family links.');
        return;
      }
      const plan = planFamilyLinkTidy(appState);
      if (!plan.moves.length && !plan.placeholders.length) {
        showToast('No empty placeholders or one-parent unions found.');
        return;
      }
      const text = 'Tidy family links?\n\n' + describeFamilyLinkTidy(plan).join('\n') + '\n\nYou can undo this right after with Ctrl+Z.';
      if (!window.confirm(text)) return;
      commitMutation('Tidied family links', (s) => { applyFamilyLinkTidy(s); }, 'Tree Data');
      renderAll();
    }

    let mergeCompareState = null;

    function canRunMergeTool() {
      if (typeof canEditTree === 'function') return canEditTree();
      if (typeof isAdminAuthorized === 'function') return isAdminAuthorized();
      return false;
    }

    function openMergeDuplicatesDialog() {
      if (!canRunMergeTool()) {
        showToast('Sign in with an Editor or Admin account to merge people.');
        return;
      }
      const modal = document.getElementById('merge-duplicates-modal');
      if (!modal) return;
      modal.classList.remove('hidden');
      mergeCompareState = null;
      renderMergeDuplicatesModal();
      const first = modal.querySelector('button, [href], input, select, textarea');
      if (first) first.focus();
    }

    function closeMergeDuplicatesDialog() {
      const modal = document.getElementById('merge-duplicates-modal');
      if (modal) modal.classList.add('hidden');
      mergeCompareState = null;
    }

    function personCompareFacts(person, stateObj) {
      const families = (stateObj || appState).families || {};
      const birth = (person.events || []).find(e => e.type === 'BIRT');
      const death = (person.events || []).find(e => e.type === 'DEAT');
      const parentIds = parentIdsOf(person.id, families);
      const parentNames = parentIds.map(id => personFullName((stateObj || appState).persons[id])).filter(Boolean);
      let partnerCount = 0;
      let childCount = 0;
      Object.values(families).forEach(fam => {
        if (fam.partner1Id === person.id || fam.partner2Id === person.id) {
          partnerCount += 1;
          childCount += (fam.children || []).length;
        } else if ((fam.children || []).some(c => (c && (c.personId || c)) === person.id)) {
          /* listed as a child only */
        }
      });
      return {
        name: personFullName(person),
        given: person.given || '',
        surname: person.surname || '',
        altName: person.altName || '',
        nickname: person.nickname || '',
        givenMr: person.givenMr || '',
        surnameMr: person.surnameMr || '',
        altNameMr: person.altNameMr || '',
        nicknameMr: person.nicknameMr || '',
        sex: person.sex || '',
        livingStatus: person.livingStatus || '',
        village: person.village || '',
        bio: person.bio || '',
        photoUrl: person.photoUrl || '',
        emails: (person.emails || []).join(', '),
        birth: birth ? `${birth.date || ''} ${birth.place || ''}`.trim() : '',
        death: death ? `${death.date || ''} ${death.place || ''}`.trim() : '',
        parents: parentNames.join(' · ') || '—',
        unions: String(partnerCount),
        children: String(childCount),
        eventCount: String((person.events || []).length)
      };
    }

    const MERGE_COMPARE_FIELDS = [
      ['given', 'Given name'],
      ['surname', 'Surname'],
      ['altName', 'Also known as'],
      ['nickname', 'Nickname'],
      ['givenMr', 'Marathi given name'],
      ['surnameMr', 'Marathi surname'],
      ['altNameMr', 'Marathi maiden / birth surname'],
      ['nicknameMr', 'Marathi nickname'],
      ['sex', 'Sex'],
      ['livingStatus', 'Living status'],
      ['birth', 'Birth'],
      ['death', 'Death'],
      ['village', 'Place / village'],
      ['emails', 'Emails'],
      ['bio', 'Notes'],
      ['photoUrl', 'Photo'],
      ['parents', 'Parents'],
      ['unions', 'Unions'],
      ['children', 'Children in unions'],
      ['eventCount', 'Recorded events']
    ];

    function renderMergeDuplicatesModal() {
      const listEl = document.getElementById('merge-dup-list');
      const compareEl = document.getElementById('merge-dup-compare');
      const statusEl = document.getElementById('merge-dup-status');
      if (!listEl || !compareEl) return;
      if (mergeCompareState) {
        listEl.classList.add('hidden');
        compareEl.classList.remove('hidden');
        renderMergeCompare(compareEl);
        if (statusEl) statusEl.textContent = 'Compare the two records, choose who to keep, then merge.';
        return;
      }
      listEl.classList.remove('hidden');
      compareEl.classList.add('hidden');
      const pairs = findDuplicatePairs(appState);
      if (statusEl) {
        statusEl.textContent = pairs.length
          ? `Found ${pairs.length} likely duplicate pair${pairs.length === 1 ? '' : 's'}.`
          : 'No likely duplicates found (same or very similar name, plus a matching date or shared parents).';
      }
      if (!pairs.length) {
        listEl.innerHTML = '<p class="text-sm text-slate-600 px-1 py-6 text-center">Nothing to merge right now. You can still open this later if a person was entered twice.</p>';
        return;
      }
      listEl.innerHTML = pairs.slice(0, 80).map(pair => {
        const a = appState.persons[pair.a];
        const b = appState.persons[pair.b];
        const partnerNote = pair.partners
          ? '<span class="text-[10px] font-semibold uppercase tracking-wide text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">Partners — unlink first</span>'
          : '';
        return `<button type="button" class="merge-dup-row w-full text-left rounded-xl border border-parchment-300 bg-parchment-50 hover:bg-white hover:border-archival-indigo px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3" data-merge-a="${escapeHtml(pair.a)}" data-merge-b="${escapeHtml(pair.b)}">
          <span class="flex-1 min-w-0">
            <span class="block text-sm font-semibold text-slate-900 truncate">${escapeHtml(personFullName(a))}</span>
            <span class="block text-xs text-slate-600 truncate">${escapeHtml(personFullName(b))}</span>
          </span>
          <span class="flex items-center gap-2 shrink-0">
            ${partnerNote}
            <span class="text-[10px] font-mono text-slate-500">score ${pair.score}</span>
          </span>
        </button>`;
      }).join('');
    }

    function renderMergeCompare(compareEl) {
      const { a, b, keep } = mergeCompareState;
      const personA = appState.persons[a];
      const personB = appState.persons[b];
      if (!personA || !personB) {
        compareEl.innerHTML = '<p class="text-sm text-rose-700">One of these people is no longer in the tree.</p>';
        return;
      }
      const factsA = personCompareFacts(personA, appState);
      const factsB = personCompareFacts(personB, appState);
      const partnerBlock = arePartners(a, b, appState.families)
        ? '<p class="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">These two people are partners in a union. Unlink that relationship before merging.</p>'
        : '';
      const fieldRows = MERGE_COMPARE_FIELDS.map(([key, label]) => {
        const left = key === 'photoUrl' ? (factsA.photoUrl ? 'Has a photo' : '—') : (factsA[key] || '—');
        const right = key === 'photoUrl' ? (factsB.photoUrl ? 'Has a photo' : '—') : (factsB[key] || '—');
        const differ = String(factsA[key] || '') !== String(factsB[key] || '');
        return `<tr class="${differ ? 'bg-amber-50/60' : ''}">
          <th class="text-left text-[11px] font-semibold text-slate-600 px-2 py-1.5 align-top whitespace-nowrap">${escapeHtml(label)}</th>
          <td class="text-xs text-slate-800 px-2 py-1.5 align-top break-words">${escapeHtml(left)}</td>
          <td class="text-xs text-slate-800 px-2 py-1.5 align-top break-words">${escapeHtml(right)}</td>
        </tr>`;
      }).join('');
      compareEl.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <button type="button" id="merge-dup-back" class="text-xs font-semibold text-archival-indigo hover:underline">← All matches</button>
        </div>
        ${partnerBlock}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="border rounded-xl p-3 cursor-pointer ${keep === a ? 'border-archival-indigo bg-indigo-50/40' : 'border-parchment-300'}">
            <input type="radio" name="merge-keep" value="${escapeHtml(a)}" ${keep === a ? 'checked' : ''} class="mr-2 align-middle" />
            <span class="text-sm font-semibold text-slate-900">Keep this person</span>
            <div class="mt-1 text-sm text-slate-800">${escapeHtml(factsA.name)}</div>
            <div class="text-[10px] font-mono text-slate-500">${escapeHtml(a)}</div>
          </label>
          <label class="border rounded-xl p-3 cursor-pointer ${keep === b ? 'border-archival-indigo bg-indigo-50/40' : 'border-parchment-300'}">
            <input type="radio" name="merge-keep" value="${escapeHtml(b)}" ${keep === b ? 'checked' : ''} class="mr-2 align-middle" />
            <span class="text-sm font-semibold text-slate-900">Keep this person</span>
            <div class="mt-1 text-sm text-slate-800">${escapeHtml(factsB.name)}</div>
            <div class="text-[10px] font-mono text-slate-500">${escapeHtml(b)}</div>
          </label>
        </div>
        <div class="overflow-auto max-h-[42vh] border border-parchment-200 rounded-xl">
          <table class="w-full text-left">
            <thead class="bg-parchment-50 text-[10px] uppercase tracking-wide text-slate-500">
              <tr><th class="px-2 py-1.5">Field</th><th class="px-2 py-1.5">Left</th><th class="px-2 py-1.5">Right</th></tr>
            </thead>
            <tbody>${fieldRows}</tbody>
          </table>
        </div>
        <p class="text-[11px] text-slate-500">The kept person receives the other record’s relationships, emails, events, and notes. Empty fields on the kept person are filled from the other. This is written to the change log and can be reverted.</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="merge-dup-close px-3 py-2 text-xs font-semibold rounded-xl border border-parchment-300 text-slate-700">Cancel</button>
          <button type="button" id="merge-dup-apply" class="px-3 py-2 text-xs font-semibold rounded-xl bg-archival-indigo text-white disabled:opacity-40">Merge into the kept person</button>
        </div>`;
    }

    function applySelectedMerge() {
      if (!mergeCompareState) return;
      const primaryId = mergeCompareState.keep;
      const secondaryId = primaryId === mergeCompareState.a ? mergeCompareState.b : mergeCompareState.a;
      if (arePartners(primaryId, secondaryId, appState.families)) {
        showToast('These two people are partners in a union. Unlink that relationship before merging.');
        return;
      }
      const summary = `Merged duplicate person ${secondaryId} into ${primaryId}`;
      const run = (state) => {
        const result = mergePeopleIntoState(state, primaryId, secondaryId);
        if (!result.ok) throw new Error(result.error || 'Merge failed.');
      };
      const finish = (ok) => {
        if (ok === false) return;
        mergeCompareState = null;
        renderMergeDuplicatesModal();
      };
      if (typeof commitMutation === 'function') {
        finish(commitMutation(summary, run, 'Tree Data'));
      } else if (typeof commitTreeDataMutation === 'function') {
        Promise.resolve(commitTreeDataMutation(summary, run)).then(finish);
      } else {
        showToast('Merge is unavailable on this page.');
      }
    }

    function bindMergeDuplicatesUi() {
      const modal = document.getElementById('merge-duplicates-modal');
      if (!modal || modal.dataset.bound === '1') return;
      modal.dataset.bound = '1';
      modal.addEventListener('click', (event) => {
        if (event.target === modal || event.target.id === 'merge-dup-cancel' || event.target.closest('.merge-dup-close') || event.target.id === 'merge-dup-backdrop') {
          closeMergeDuplicatesDialog();
          return;
        }
        const row = event.target.closest('.merge-dup-row');
        if (row) {
          mergeCompareState = { a: row.dataset.mergeA, b: row.dataset.mergeB, keep: row.dataset.mergeA };
          renderMergeDuplicatesModal();
          return;
        }
        if (event.target.id === 'merge-dup-back') {
          mergeCompareState = null;
          renderMergeDuplicatesModal();
          return;
        }
        if (event.target.id === 'merge-dup-apply') applySelectedMerge();
      });
      modal.addEventListener('change', (event) => {
        if (event.target && event.target.name === 'merge-keep' && mergeCompareState) {
          mergeCompareState.keep = event.target.value;
          renderMergeDuplicatesModal();
        }
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeMergeDuplicatesDialog();
      });
    }

    function resolveCentralPersonIdForUser() {
      const email = getActiveUserEmail();
      if (email) {
        const matched = findPersonByEmailInState(appState, email);
        if (matched) return matched.id;
        const perm = (appState.accessControl?.permissions || []).find(
          pm => (pm.email || '').toLowerCase() === email
        );
        if (perm && perm.personId && appState.persons[perm.personId]) {
          return perm.personId;
        }
      }
      if (appState.centralPersonId && appState.persons[appState.centralPersonId]) {
        return appState.centralPersonId;
      }
      return Object.keys(appState.persons)[0] || null;
    }

    /* =====================================================================
     * 4. FIREBASE HOSTING AUTO-CONFIG & NON-BLOCKING PERSISTENT GOOGLE SSO
     * ===================================================================== */
    // Prefer the current *.web.app host for Auth so sign-in uses /__/auth/handler
    // on this origin instead of <project>.firebaseapp.com from /__/firebase/init.json.
    async function resolveFirebaseConfig() {
      let config = null;
      if (window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey) {
        config = window.FIREBASE_CONFIG;
      } else if (typeof __firebase_config !== 'undefined' && __firebase_config) {
        config = JSON.parse(__firebase_config);
      } else {
        try {
          const resp = await fetch('/__/firebase/init.json', { cache: 'no-store' });
          if (resp.ok) {
            const jsonCfg = await resp.json();
            if (jsonCfg && jsonCfg.apiKey) config = jsonCfg;
          }
        } catch (e) {}
      }
      return applyHostingAuthDomain(config);
    }

    function getArchiveDocRef() {
      if (!db) return null;
      return doc(db, 'archives', getArchiveId());
    }

    function getLogDocRef() {
      if (!db) return null;
      return doc(db, 'archives', getArchiveLogId());
    }

    function stopDocListeners() {
      if (unsubscribeArchive) { unsubscribeArchive(); unsubscribeArchive = null; }
      if (unsubscribeLog) { unsubscribeLog(); unsubscribeLog = null; }
      stopEditLocks();
    }

    /* =====================================================================
     * PER-PERSON EDIT LOCKS (prototype, src/edit-locks.js)
     * Off until the lock rules are deployed (EDIT_LOCKS_ENABLED). When on,
     * opening an edit form for a person takes a lock under the configured archive;
     * others see "X is editing" live and their edit form for that person is
     * paused. If locks cannot be used (rules missing, offline), editing goes on
     * and the revision guard still refuses a conflicting save.
     * ===================================================================== */
    const EDIT_LOCKS_ENABLED = false;
    let editLockManager = null;
    const heldLockIds = new Set();
    function startEditLocks() {
      if (!EDIT_LOCKS_ENABLED || editLockManager || !db || !firebaseUser) return;
      editLockManager = createEditLockManager({
        db,
        fsApi: { doc, collection, onSnapshot, runTransaction, deleteDoc, serverTimestamp, Timestamp },
        user: { uid: firebaseUser.uid, email: firebaseUser.email, name: (sessionAuth && sessionAuth.displayName) || firebaseUser.email },
        onChange: () => applyEditLockUi(),
        onError: (err) => console.warn('Edit locks unavailable:', err && err.code)
      });
      editLockManager.watch();
    }
    function stopEditLocks() {
      if (editLockManager) { try { editLockManager.stop(); } catch (e) {} }
      editLockManager = null;
      heldLockIds.clear();
    }
    window.addEventListener('pagehide', () => { if (editLockManager) editLockManager.releaseAll(); heldLockIds.clear(); });
    function personEditFormOpen() {
      return Boolean(quickEditIsOpen() || (uiState.inspectorOpen && canEditTree()
        && (uiState.inspectorTab === 'edit' || uiState.inspectorTab === 'add' || uiState.editingFactItem || uiState.showFactAddForm)));
    }
    function formatLockClock(ts) {
      const ms = ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Number(ts) || 0;
      if (!ms) return '';
      return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    function applyEditLockUi() {
      const roots = [];
      const insp = document.getElementById('inspector-body');
      if (insp) roots.push(insp);
      const qeSlot = document.getElementById('qe-lock-slot');
      const qeModal = document.getElementById('modal-quick-edit');
      if (qeSlot && qeModal && !qeModal.classList.contains('hidden')) roots.push(qeSlot);
      if (!roots.length) return;
      for (const body of roots) {
        body.querySelectorAll('[data-edit-lock-banner]').forEach(el => el.remove());
        const scope = body.id === 'qe-lock-slot' ? qeModal : body;
        scope.querySelectorAll('[data-lock-disabled]').forEach(el => { el.disabled = false; el.removeAttribute('data-lock-disabled'); });
      }
      const pid = appState.selectedPersonId;
      if (!editLockManager) return;
      const editing = Boolean(pid) && personEditFormOpen();
      for (const id of [...heldLockIds]) {
        if (id !== pid || !editing) { heldLockIds.delete(id); editLockManager.release(id); }
      }
      if (!pid) return;
      const lock = editLockManager.lockFor(pid);
      const other = lock && lock.live && !lock.mine ? lock : null;
      if (editing && !other && !heldLockIds.has(pid)) {
        heldLockIds.add(pid);
        editLockManager.acquire(pid).then((r) => { if (!r.ok) { heldLockIds.delete(pid); applyEditLockUi(); } }).catch(() => { heldLockIds.delete(pid); });
      }
      if (!other) return;
      const who = escapeHtml(other.holderName || other.holderEmail || 'Someone');
      const until = formatLockClock(other.expiresAt);
      for (const body of roots) {
        const banner = document.createElement('div');
        banner.setAttribute('data-edit-lock-banner', pid);
        banner.setAttribute('role', 'status');
        banner.className = 'mx-4 mt-3 mb-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900';
        banner.innerHTML = `<div class="font-semibold">🔒 ${who} is editing this person right now.</div>`
          + `<div class="mt-0.5">${editing ? 'Your edit form is paused so the two of you do not overwrite each other. It unlocks as soon as they finish' : 'You can view; editing unlocks when they finish'}${until ? ` (at the latest about ${escapeHtml(until)} if their page closes)` : ''}.</div>`
          + (canAccessAdminPanel() ? `<button type="button" data-force-release-lock="${escapeAttr(pid)}" class="mt-1.5 text-[11px] font-semibold text-rose-700 hover:underline">Force release (admin)</button>` : '');
        body.prepend(banner);
        if (editing) {
          const scope = body.id === 'qe-lock-slot' ? qeModal : body;
          scope.querySelectorAll('input, select, textarea, button[type="submit"], #btn-qe-save, #btn-qe-ok, #btn-qe-invite').forEach(el => {
            if (el.closest('[data-edit-lock-banner]') || el.disabled) return;
            el.disabled = true;
            el.setAttribute('data-lock-disabled', '1');
          });
        }
      }
    }
    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest && e.target.closest('[data-force-release-lock]');
      if (!btn || !editLockManager || !canAccessAdminPanel()) return;
      const id = btn.getAttribute('data-force-release-lock');
      editLockManager.forceRelease(id)
        .then(() => showToast('Edit lock released. The other person\'s unsaved changes will be refused if they conflict.'))
        .catch((err) => showToast('Could not release the lock: ' + ((err && err.code) || 'error')));
    });




    function assembleStateFromDocs(mainData, logData) {
      if (!mainData && !logData) return null;
      let parsed = null;
      const mainJson = mainData ? readMainPayloadJson(mainData) : null; // plain or gzip; throws on an unknown encoding
      if (mainJson) {
        parsed = JSON.parse(mainJson);
      } else if (mainData) {
        parsed = createBlankDataset();
      } else {
        parsed = createBlankDataset();
      }
      // The top-level superAdminEmail is protected by the rules (it must equal
      // the hardcoded Super Admin). Never trust a different value an editor
      // may have written into payloadJson.
      if (parsed && mainData && typeof mainData.superAdminEmail === 'string' && mainData.superAdminEmail.trim()) {
        parsed.superAdminEmail = mainData.superAdminEmail.trim().toLowerCase();
      }
      const extracted = extractEmbeddedLog(parsed);
      const mergedLog = mergeLogStates(extracted.embeddedLog, logStateFromLogDoc(logData));
      const state = normalizeAppState({
        ...extracted.tree,
        changeEvents: mergedLog.changeEvents,
        changeSequence: mergedLog.changeSequence
      });
      // Roles come from the rules-protected lists on the document, not from
      // accessControl.permissions in payloadJson (which any editor can write).
      const aclReport = reconcilePermissionsWithMainDoc(state, mainData, {
        superAdminEmail: getStoredSuperAdminEmail(state),
        findPersonByEmail: (em) => findPersonByEmailInState(state, em)
      });
      return {
        state,
        aclReport,
        hadEmbeddedLog: Boolean(extracted.hadEmbeddedLog && ((extracted.embeddedLog?.changeEvents || []).length > 0 || (extracted.embeddedLog?.changeSequence || 0) > 0)),
        hadEmbeddedShape: extracted.hadEmbeddedLog
      };
    }

    // Parse the main Firestore document into app state. If a dedicated log document
    // is also supplied, the change log is taken from there (with a safe merge if the
    // main payload still has a legacy embedded log).
    function stateFromArchiveDoc(data, logData) {
      const assembled = assembleStateFromDocs(data, logData);
      return assembled ? assembled.state : null;
    }

    function applyLoadedDocuments(mainData, logData) {
      const assembled = assembleStateFromDocs(mainData, logData);
      if (!assembled) return null;
      appState = assembled.state;
      pendingLogMigration = assembled.hadEmbeddedLog || assembled.hadEmbeddedShape;
      archiveBaseUpdatedAt = (mainData && mainData.updatedAt) || null;
      archiveBaseRevision = (mainData && mainData.revision != null) ? mainData.revision : null;
      logBaseUpdatedAt = (logData && logData.updatedAt) || null;
      latestMainData = mainData || null;
      latestLogData = logData || null;
      notifyAclReport(assembled.aclReport);
      return assembled;
    }

    let lastAclNotice = '';
    function notifyAclReport(report) {
      if (!report || !report.applied) return;
      const msg = describeAclReport(report);
      if (msg) console.warn(msg);
      let text = msg;
      if (report.legacyNoAdminList && report.unverifiedAdmins.length) {
        text = (text ? text + ' ' : '') + 'Please review the Admin role for: ' + report.unverifiedAdmins.join(', ')
          + '. Older data could not confirm it; your next save stores roles in the protected lists.';
      }
      if (!text || !canManageAccess()) return;
      if (text === lastAclNotice) return;
      lastAclNotice = text;
      try { showToast(text); } catch (e) {}
    }

    function canManageAccess(stateObj = appState) {
      return isSuperAdminEmail(getActiveUserEmail(), stateObj);
    }

    function frozenAccessListsFromDoc(stateObj) {
      return frozenAccessListsFromMainDoc(latestMainData, getStoredSuperAdminEmail(stateObj));
    }

    function computeRuleAccessLists(stateObj) {
      // Editors and in-app Admins must send the exact lists already on the
      // document (Option B). Only the Super Admin rebuilds them, from
      // permissions that were reconciled with the protected lists on load.
      if (!canManageAccess(stateObj)) {
        return frozenAccessListsFromDoc(stateObj);
      }
      return computeAccessListsFromPermissions(stateObj.accessControl?.permissions || [], getStoredSuperAdminEmail(stateObj));
    }


    /* =====================================================================
     * SERIALIZED, CONFLICT-AWARE FIRESTORE SAVES
     * - Saves run one at a time and coalesce (only the newest state is sent).
     * - A transaction checks that nobody else saved since our copy was loaded,
     *   so one session can no longer silently overwrite another's edits.
     * - The family tree is written to the configured archive document. The change log
     *   (history and revert snapshots) is written to the configured log document
     *   in the same transaction or batch, so each document has its own 1 MB budget.
     * - If the log document would overflow, the oldest snapshots (then oldest
     *   entries) are trimmed; the tree save is not blocked by the log size.
     * ===================================================================== */
    let archiveBaseUpdatedAt = null;  // updatedAt of the remote main doc appState derives from
    let archiveBaseRevision = null;   // revision of that same remote main doc
    let logBaseUpdatedAt = null;      // updatedAt of the remote log doc
    let pendingSaveState = null;
    let saveChain = Promise.resolve();
    let pendingLogMigration = false;
    let latestMainData = null;
    let latestLogData = null;









    function shouldDeferLogMigration() {
      return Boolean(pendingLogMigration);
    }

    function splitStateForWrite(stateObj, opts = {}) {
      const src = stateObj || createBlankDataset();
      const keepEmbedded = opts.keepEmbedded === true;
      const tree = {};
      Object.keys(src).forEach(k => {
        if (keepEmbedded || (k !== 'changeEvents' && k !== 'changeSequence')) tree[k] = src[k];
      });
      return {
        tree,
        log: {
          changeEvents: Array.isArray(src.changeEvents) ? src.changeEvents : [],
          changeSequence: typeof src.changeSequence === 'number' ? src.changeSequence : 0
        },
        keepEmbedded
      };
    }



    function buildMainDocFields(treeState, payloadJson, metaExtras = {}) {
      const aclLists = computeRuleAccessLists(treeState);
      return {
        title: treeState.tree?.title || getSiteTitle(),
        revision: treeState.tree?.revision || 1,
        superAdminEmail: aclLists.superAdminEmail || '',
        authorizedEmails: aclLists.authorizedEmails || [],
        editorEmails: aclLists.editorEmails || [],
        ...(Array.isArray(aclLists.adminEmails) ? { adminEmails: aclLists.adminEmails } : {}),
        updatedAt: metaExtras.updatedAt || new Date().toISOString(),
        updatedByEmail: metaExtras.updatedByEmail != null ? metaExtras.updatedByEmail : (getActiveUserEmail() || ''),
        updatedByUid: metaExtras.updatedByUid != null ? metaExtras.updatedByUid : ((firebaseUser && firebaseUser.uid) || ''),
        payloadJson: payloadJson != null ? String(payloadJson) : JSON.stringify(treeState)
      };
    }

    function buildLogDocFields(logState, metaExtras = {}) {
      return {
        changeLogJson: JSON.stringify({
          changeEvents: (logState && logState.changeEvents) || [],
          changeSequence: (logState && typeof logState.changeSequence === 'number') ? logState.changeSequence : 0
        }),
        updatedAt: metaExtras.updatedAt || new Date().toISOString(),
        updatedByEmail: metaExtras.updatedByEmail != null ? metaExtras.updatedByEmail : (getActiveUserEmail() || ''),
        updatedByUid: metaExtras.updatedByUid != null ? metaExtras.updatedByUid : ((firebaseUser && firebaseUser.uid) || '')
      };
    }


    /* =====================================================================
     * COMPACT CHANGE LOG (osr-diff-v1)
     * Each entry stores a diff of only the touched people, families, title
     * and permissions. At most LOG_CHECKPOINT_LIMIT full snapshots are kept
     * as checkpoints so a revert can be rebuilt and checked.
     * ===================================================================== */
























    function estimateAllStorage(stateObj, metaExtras) {
      const split = splitStateForWrite(stateObj);
      const mainMeta = buildMainDocFields(split.tree, '', metaExtras);
      delete mainMeta.payloadJson;
      // Same shape a save would write (compressed when the stored document is).
      const mainFields = prepareMainFields(mainMeta, JSON.stringify(split.tree), latestMainData).fields;
      const logFields = buildLogDocFields(split.log, metaExtras);
      return {
        main: describeMainStorage(mainFields, split.tree),
        log: describeLogStorage(logFields, split.log)
      };
    }

    // Kept as a convenience for tests and older call sites: estimate the MAIN document only.
    function estimateArchiveStorage(stateObj, payloadJson, metaExtras) {
      const split = splitStateForWrite(stateObj);
      const fields = buildMainDocFields(split.tree, payloadJson, metaExtras);
      return describeMainStorage(fields, split.tree);
    }

    function prepareMainWrite(treeState, metaExtras = {}) {
      const baseMeta = buildMainDocFields(treeState, '', metaExtras);
      delete baseMeta.payloadJson;
      const json = JSON.stringify(treeState);
      // Plain payloadJson, or gzip when switched on / the stored document is already compressed.
      const fit = prepareMainFields(baseMeta, json, latestMainData);
      const fields = fit.fields;
      const estimate = describeMainStorage(fields, treeState);
      return { ok: fit.ok, json, fields, estimate, bytes: fit.total, compressed: fit.compressed, reason: fit.ok ? null : (fit.rulesOk ? 'document' : (fit.compressed ? 'payloadGzip' : 'payloadJson')) };
    }

    // May trim oldest snapshots, then drop oldest entries, in place on logState.changeEvents.
    // Always returns ok: true once the log fits (an empty log always fits), so a large log
    // never blocks a tree save.
    function prepareLogWrite(logState, metaExtras = {}) {
      const baseMeta = {
        updatedAt: metaExtras.updatedAt || new Date().toISOString(),
        updatedByEmail: metaExtras.updatedByEmail != null ? metaExtras.updatedByEmail : (getActiveUserEmail() || ''),
        updatedByUid: metaExtras.updatedByUid != null ? metaExtras.updatedByUid : ((firebaseUser && firebaseUser.uid) || '')
      };
      const reserved = reservedSizeForFields(baseMeta, 'changeLogJson', getArchiveLogDocPath());
      const pack = () => JSON.stringify({
        changeEvents: logState.changeEvents || [],
        changeSequence: typeof logState.changeSequence === 'number' ? logState.changeSequence : 0
      });

      const trimmed = trimChangeLogToFit(logState, pack, jsonFitsInDoc, reserved);
      let json = trimmed.json;
      let fit = trimmed.fit;
      let trimmedSnapshots = trimmed.trimmedSnapshots;
      let droppedEntries = trimmed.droppedEntries;

      const fields = { ...baseMeta, changeLogJson: json };
      const estimate = describeLogStorage(fields, logState);
      return {
        ok: true,
        fitted: fit.ok,
        json,
        fields,
        estimate,
        bytes: fit.total,
        trimmedSnapshots,
        droppedEntries
      };
    }

    // Compatibility wrapper used by tests: prepare both halves of a state object.
    function prepareArchiveWrite(stateObj, metaExtras = {}) {
      const split = splitStateForWrite(stateObj);
      const main = prepareMainWrite(split.tree, metaExtras);
      const log = prepareLogWrite(split.log, metaExtras);
      return { ok: main.ok, main, log, estimate: main.estimate, bytes: main.bytes, trimmed: (log.trimmedSnapshots || 0) + (log.droppedEntries || 0), fields: main.fields, json: main.json, reason: main.reason };
    }



    function renderStorageMeter(estimates, opts = {}) {
      const card = document.getElementById('admin-storage-card');
      if (!card) return;
      const all = (estimates && estimates.main) ? estimates : estimateAllStorage(appState);
      const mainTone = paintStorageRow('main', all.main, { blocked: opts.blockedMain || opts.blocked });
      const logTone = paintStorageRow('log', all.log, { blocked: false });
      const counts = document.getElementById('admin-storage-counts');
      if (counts && all.main) {
        const people = all.main.personCount === 1 ? 'person' : 'people';
        const families = all.main.familyCount === 1 ? 'family' : 'families';
        counts.textContent = `${all.main.personCount} ${people} · ${all.main.familyCount} ${families}`;
      }
      const worst = (opts.blockedMain || opts.blocked || (all.main && all.main.percent >= 100) || (all.log && all.log.percent >= 100))
        ? 'rose'
        : ((all.main && all.main.percent >= 70) || (all.log && all.log.percent >= 70) ? (mainTone === 'rose' || logTone === 'rose' ? 'rose' : 'amber') : 'emerald');
      card.className = `bg-white border rounded-2xl p-4 sm:p-5 shadow-2xs ${
        worst === 'rose' ? 'border-rose-300' : worst === 'amber' ? 'border-amber-300' : 'border-parchment-300'
      }`;

      const projected = document.getElementById('admin-storage-projected');
      if (projected) {
        if (opts.projected && all.main && all.log) {
          if (opts.blockedMain || opts.blocked) {
            projected.textContent = `This save would use ${formatStorageKb(all.main.total)} for the tree document (${Math.round(all.main.percent)}%) and is over the safe limit, so it was not written. The change log was not changed.`;
            projected.className = 'mt-1.5 text-[11px] text-rose-800 font-medium';
          } else {
            projected.textContent = `This save would use ${formatStorageKb(all.main.total)} of 1 MB for the tree document (${Math.round(all.main.percent)}%) and ${formatStorageKb(all.log.total)} of 1 MB for the change log (${Math.round(all.log.percent)}%).`;
            projected.className = 'mt-1.5 text-[11px] text-slate-600';
          }
        } else {
          projected.className = 'hidden mt-1.5 text-[11px] text-slate-600';
          projected.textContent = '';
        }
      }

      const alert = document.getElementById('admin-storage-alert');
      if (alert) {
        const msgs = [];
        if (opts.blockedMain || opts.blocked) {
          msgs.push('The tree document is over Firestore\'s 1 MB per-document limit. Remove media or notes before saving again.');
        } else if (all.main && all.main.percent >= 90) {
          msgs.push('The tree document is above 90% of Firestore\'s 1 MB limit. Consider removing unused notes and media.');
        }
        if (all.log && all.log.percent >= 90) {
          msgs.push('The change log is above 90% of its own 1 MB limit. The oldest snapshots or entries will be trimmed automatically so tree saves can continue.');
        }
        if (msgs.length) {
          alert.classList.remove('hidden');
          alert.textContent = msgs.join(' ');
          const rose = opts.blockedMain || opts.blocked || (all.main && all.main.percent >= 100) || (all.log && all.log.percent >= 100);
          alert.className = `mt-2 text-[11px] font-medium rounded-lg px-2.5 py-1.5 ${
            rose ? 'bg-rose-50 text-rose-900 border border-rose-200' : 'bg-amber-50 text-amber-950 border border-amber-200'
          }`;
        } else {
          alert.classList.add('hidden');
          alert.textContent = '';
          alert.className = 'hidden mt-2 text-[11px] font-medium rounded-lg px-2.5 py-1.5';
        }
      }
    }















    let testWriteImpl = null;

    function persistState(stateObj) {
      if (!firebaseUser || !firebaseUser.email || !(canEditTree())) {
        return Promise.resolve({
          ok: false,
          error: { code: 'not-authorized', message: 'You must be signed in with an account that can edit the tree to save.' }
        });
      }
      pendingSaveState = stateObj;
      saveChain = saveChain.then(runQueuedSave).catch(err => {
        console.error('Save queue error:', err);
        return { ok: false, error: err };
      });
      return saveChain;
    }





    async function runQueuedSave() {
      const hooks = treeSaveHooks();
      const stateObj = pendingSaveState;
      pendingSaveState = null;
      if (!stateObj) return { ok: true, skipped: true };
      if (stateObj !== appState) {
        hooks.onStale();
        return { ok: false, stale: true, error: { code: 'aborted', message: 'Someone else saved first. Their latest version is shown — please repeat your last change.' } };
      }
      if (typeof testWriteImpl !== 'function' && typeof navigator !== 'undefined' && navigator.onLine === false) {
        const err = { code: 'unavailable', offline: true, message: OFFLINE_SAVE_MESSAGE, userMessage: OFFLINE_SAVE_MESSAGE };
        if (typeof hooks.onOffline === 'function') hooks.onOffline(err);
        else hooks.onError(err);
        return { ok: false, offline: true, error: err };
      }
      if (!firebaseUser || !firebaseUser.email) {
        return { ok: false, error: { code: 'unauthenticated', message: 'You are not signed in.' } };
      }

      syncTreeEmailsWithPermissions(stateObj);
      // Pages that cannot manage access never write access changes into
      // payloadJson: rebuild permissions from the protected lists first.
      if (!canManageAccess(stateObj) && latestMainData) {
        reconcilePermissionsWithMainDoc(stateObj, latestMainData, {
          superAdminEmail: getStoredSuperAdminEmail(stateObj),
          findPersonByEmail: (em) => findPersonByEmailInState(stateObj, em)
        });
      }
      // Server-side conflict guard: the rules accept only stored revision + 1.
      stateObj.tree = stateObj.tree || {};
      stateObj.tree.revision = nextArchiveRevision(archiveBaseRevision, stateObj.tree.revision);
      const stamp = new Date().toISOString();
      const meta = {
        updatedAt: stamp,
        updatedByEmail: getActiveUserEmail(),
        updatedByUid: firebaseUser.uid
      };
      const deferMigration = shouldDeferLogMigration();
      const split = splitStateForWrite(stateObj, { keepEmbedded: deferMigration });
      const preparedMain = prepareMainWrite(split.tree, meta);
      const preparedLog = deferMigration
        ? { ok: true, fields: null, estimate: estimateAllStorage(stateObj).log, trimmedSnapshots: 0, droppedEntries: 0 }
        : prepareLogWrite(split.log, meta);
      renderStorageMeter({ main: preparedMain.estimate, log: preparedLog.estimate }, { projected: true, blockedMain: !preparedMain.ok });
      if (!preparedMain.ok) {
        hooks.onTooLarge(preparedMain.bytes);
        return { ok: false, blocked: true, error: { code: 'resource-exhausted', message: 'The tree document (~' + formatStorageKb(preparedMain.bytes) + ') exceeds Firestore\'s 1 MB document limit.' } };
      }
      if (preparedLog.trimmedSnapshots > 0 || preparedLog.droppedEntries > 0) {
        hooks.onLogTrimmed(preparedLog.trimmedSnapshots, preparedLog.droppedEntries);
      }
      if (preparedMain.estimate.percent >= 90) hooks.onNearLimit(preparedMain.estimate, 'tree');
      else if (preparedLog.estimate.percent >= 90) hooks.onNearLimit(preparedLog.estimate, 'log');

      if (typeof testWriteImpl === 'function') {
        rememberOwnStamp(stamp);
        hooks.onSaving && hooks.onSaving();
        try {
          const result = await testWriteImpl(preparedMain.fields, deferMigration ? null : preparedLog.fields, { split, preparedMain, preparedLog, deferMigration });
          if (result && result.ok === false) return result;
          archiveBaseUpdatedAt = stamp;
          if (preparedMain.fields && preparedMain.fields.revision != null) archiveBaseRevision = preparedMain.fields.revision;
          if (!deferMigration) logBaseUpdatedAt = stamp;
          latestMainData = preparedMain.fields;
          if (!deferMigration) latestLogData = preparedLog.fields;
          hooks.onSaved && hooks.onSaved();
          return { ok: true, main: preparedMain.fields, log: deferMigration ? null : preparedLog.fields, estimate: { main: preparedMain.estimate, log: preparedLog.estimate } };
        } catch (err) {
          hooks.onError && hooks.onError(err);
          return { ok: false, error: err };
        }
      }

      const mainRef = getArchiveDocRef();
      const logRef = getLogDocRef();
      if (!db || !mainRef || !logRef) {
        return { ok: false, error: { code: 'failed-precondition', message: 'Firestore is not initialized.' } };
      }
      const baseMain = archiveBaseUpdatedAt;
      const baseLog = logBaseUpdatedAt;
      const baseMainRevision = archiveBaseRevision;
      rememberOwnStamp(stamp);
      hooks.onSaving();

      try {
        const conflict = await writeArchiveAndLog(mainRef, logRef, preparedMain.fields, deferMigration ? null : preparedLog.fields, baseMain, baseLog, baseMainRevision);
        if (conflict) {
          hooks.onConflict(conflict.main, conflict.log);
          return { ok: false, conflict: true, error: { code: 'aborted', message: 'Someone else saved first. Their latest version is shown — please repeat your last change.' } };
        }
        archiveBaseUpdatedAt = stamp;
        if (preparedMain.fields && preparedMain.fields.revision != null) {
          archiveBaseRevision = preparedMain.fields.revision;
        }
        if (!deferMigration) logBaseUpdatedAt = stamp;
        latestMainData = preparedMain.fields;
        if (!deferMigration) latestLogData = preparedLog.fields;
        if (syncChannel) {
          try { syncChannel.postMessage({ type: 'FIRESTORE_COMMITTED' }); } catch (e) {}
        }
        hooks.onSaved();
        scheduleGuestViewRefresh();
        return { ok: true };
      } catch (err) {
        hooks.onError(err);
        return { ok: false, error: err };
      }
    }

    function setCloudSyncIndicatorBadge(text) {
      const busy = /saving|syncing|loading/i.test(text);
      const bad = /blocked|error|restricted|too large|missing|interrupted|offline|required|init/i.test(text);
      const kind = bad ? 'offline' : busy ? 'syncing' : 'saved';
      setCloudSyncIndicator(kind, text);
    }

    function describeLogTrim(snapshots, entries) {
      const parts = [];
      if (snapshots > 0) parts.push(`snapshots from the ${snapshots} oldest change-log entr${snapshots === 1 ? 'y' : 'ies'}`);
      if (entries > 0) parts.push(`${entries} oldest change-log entr${entries === 1 ? 'y' : 'ies'}`);
      return parts.join(' and ');
    }

    function adoptRemoteState(mainData, logData) {
      const prevSelected = appState.selectedPersonId;
      applyLoadedDocuments(mainData, logData);
      if (prevSelected && appState.persons[prevSelected]) appState.selectedPersonId = prevSelected;
      undoStack = [];
      redoStack = [];
    }

    function treeSaveHooks() {
      return {
        onSaving: () => setCloudSyncIndicator('syncing', 'Saving to Firestore...'),
        onSaved: () => setCloudSyncIndicator('saved', 'Firestore Saved ✓'),
        onLogTrimmed: (snapshots, entries) => {
          showToast(`Change log near its own 1 MB limit — trimmed ${describeLogTrim(snapshots, entries)} so the tree could still be saved.`);
        },
        onTooLarge: (bytes) => {
          setCloudSyncIndicator('offline', 'Archive Too Large');
          showToast(`Not saved: the tree document (~${formatStorageKb(bytes)}) exceeds Firestore's 1 MB document limit. Remove media or notes, or ask an admin for help.`);
        },
        onNearLimit: (estimate, which) => {
          const label = which === 'log' ? 'change log' : 'tree document';
          showToast(`Warning: the ${label} is at ${Math.round(estimate.percent)}% of Firestore's 1 MB document limit.`);
        },
        onStale: () => {
          setCloudSyncIndicator('saved', 'Firestore Synced ✓');
          showToast('Someone else saved first. Their latest version is shown — please repeat your last change.');
          renderAll();
        },
        onConflict: (remoteMain, remoteLog) => {
          try { adoptRemoteState(remoteMain || latestMainData, remoteLog || latestLogData); } catch (e) { console.error('Conflict reload parse error:', e); }
          setCloudSyncIndicator('saved', 'Firestore Synced ✓');
          applyUserIdentityToTree(false);
          showToast('Someone else saved first. Their latest version is shown — please repeat your last change.');
        },
        onOffline: (err) => {
          console.warn('Firestore save skipped because this device is offline:', err);
          setCloudSyncIndicator('offline', 'Offline — save when you reconnect');
          showToast(OFFLINE_SAVE_MESSAGE);
        },
        onError: (err) => {
          console.error('Firestore save error:', err);
          const formatted = formatFirestoreError(err);
          if (formatted.offline) {
            setCloudSyncIndicator('offline', 'Offline — save when you reconnect');
          } else {
            setCloudSyncIndicator('offline', 'Firestore Write Blocked');
          }
          showToast(formatted.text);
        }
      };
    }

    async function initFirebaseAndPersistence() {
      const config = await resolveFirebaseConfig();
      if (!config) {
        authStateResolved = true;
        setCloudSyncIndicator('offline', 'Firebase Config Missing');
        renderAll();
        return;
      }

      try {
        firebaseApp = initializeApp(config);
        auth = getAuth(firebaseApp);
        db = await openFirestoreDatabase(firebaseApp);
        try { firebaseStorage = getStorage(firebaseApp); } catch (storageErr) { firebaseStorage = null; }
        startAppCheckIfConfigured(firebaseApp);

        try {
          await setPersistence(auth, browserLocalPersistence);
        } catch (persistErr) {
          try {
            await setPersistence(auth, browserSessionPersistence);
          } catch (sessErr) {}
        }

        // Non-blocking redirect result check so iframes never stall
        getRedirectResult(auth).catch((redirErr) => {
          console.warn('Redirect sign-in note:', redirErr?.code || redirErr);
        });

        handleAuthUser = async (user) => {
          const myGeneration = ++authGeneration;
          authStateResolved = true;
          firebaseUser = user;
          firestoreAccessDenied = false;
          archiveBaseUpdatedAt = null;
          archiveBaseRevision = null;
          logBaseUpdatedAt = null;
          pendingSaveState = null;
          pendingLogMigration = false;
          latestMainData = null;
          latestLogData = null;
          stopDocListeners();
          guestSession = { active: false, token: '', status: '' };
          const guestToken = pendingGuestToken();

          // A share link (?t=...) with nobody signed in: sign in anonymously,
          // silently. onAuthStateChanged then comes back with that user.
          if (!user && guestToken && !guestSignInAttempted) {
            guestSignInAttempted = true;
            guestSession.status = 'opening';
            signInAnonymously(auth).catch((anonErr) => {
              console.warn('Guest sign-in failed:', anonErr?.code || anonErr);
              guestSession = { active: false, token: '', status: anonErr?.code === 'auth/operation-not-allowed' || anonErr?.code === 'auth/admin-restricted-operation' ? 'anon-disabled' : 'inactive' };
              renderAll();
            });
          }
          if (user && !user.email && guestToken) {
            sessionAuth = { email: '', displayName: '', photoURL: '', isAuthenticated: false };
            purgeLocalCachedRecords();
            await enterGuestView(user, guestToken, myGeneration);
            return;
          }

          if (!user || !user.email) {
            const keepStatus = guestSession.status;
            sessionAuth = { email: '', displayName: '', photoURL: '', isAuthenticated: false };
            appState = normalizeAppState(createBlankDataset());
            undoStack = [];
            redoStack = [];
            purgeLocalCachedRecords();
            stopDocListeners();
            closeInspector();
            guestSession.status = keepStatus;
            setCloudSyncIndicator('offline', 'Sign In Required');
            renderAll();
            return;
          }

          const signedEmail = user.email.trim().toLowerCase();
          sessionAuth = {
            email: signedEmail,
            displayName: user.displayName || signedEmail.split('@')[0],
            photoURL: user.photoURL || '',
            isAuthenticated: true
          };

          const docRef = getArchiveDocRef();
          const logRef = getLogDocRef();
          setCloudSyncIndicator('syncing', 'Loading Firestore...');

          try {
            const [initialSnap, logSnap] = await Promise.all([getDoc(docRef), getDoc(logRef)]);
            if (myGeneration !== authGeneration) return; // account changed while loading
            if (!initialSnap.exists()) {
              const expected = getConfiguredSuperAdminEmail();
              if (expected && signedEmail !== expected) {
                showToast('This archive has not been created yet. Sign in as the Super Admin to set it up.');
                appState = normalizeAppState(createBlankDataset());
                purgeLocalCachedRecords();
                setCloudSyncIndicator('offline', 'Setup required');
                renderAll();
                return;
              }
              const fresh = createBlankDataset();
              fresh.superAdminEmail = expected || signedEmail;
              syncTreeEmailsWithPermissions(fresh);
              appState = normalizeAppState(fresh);
              await persistState(appState);
              if (myGeneration !== authGeneration) return;
              showToast(`Initialized ${getSiteTitle()} in Firestore (Super Admin: ${fresh.superAdminEmail})`);
            } else {
              applyLoadedDocuments(initialSnap.data(), logSnap.exists() ? logSnap.data() : null);
              undoStack = [];
              redoStack = [];
              if (pendingLogMigration && isSuperAdminEmail(signedEmail)) {
                showToast('The change log is still in the tree document. Open migrate-log.html to download a backup and move it; regular saves will not move it automatically.');
              }
            }
          } catch (readErr) {
            if (myGeneration !== authGeneration) return;
            if (readErr?.code === 'permission-denied' && guestToken) {
              // Signed in with Google but not on the lists: keep the guest view
              // from the share link (now with an email, so they can suggest).
              purgeLocalCachedRecords();
              await enterGuestView(user, guestToken, myGeneration);
              return;
            }
            if (readErr?.code === 'permission-denied') {
              firestoreAccessDenied = true;
              appState = normalizeAppState(createBlankDataset());
              purgeLocalCachedRecords();
              setCloudSyncIndicator('offline', 'Access Restricted');
              renderAll();
              return;
            }
            console.error('Initial Firestore read error:', readErr);
          }

          stopDocListeners();
          const onDenied = (err, label) => {
            if (myGeneration !== authGeneration) return;
            if (err?.code === 'permission-denied') {
              firestoreAccessDenied = true;
              appState = normalizeAppState(createBlankDataset());
              purgeLocalCachedRecords();
              setCloudSyncIndicator('offline', 'Access Restricted');
              renderAll();
            } else {
              console.error(label, err);
              setCloudSyncIndicator('offline', 'Sync Interrupted');
            }
          };
          startEditLocks();
          unsubscribeArchive = onSnapshot(
            docRef,
            (docSnap) => {
              if (myGeneration !== authGeneration) return;
              if (!firebaseUser || !firebaseUser.email) return;
              if (!docSnap.exists()) return;
              const wasDenied = firestoreAccessDenied;
              firestoreAccessDenied = false;
              const data = docSnap.data();
              if (!data) return;
              if (isOwnEchoSnapshot(data) && !wasDenied) {
                if (data.updatedAt) archiveBaseUpdatedAt = data.updatedAt;
                if (data.revision != null) archiveBaseRevision = data.revision;
                latestMainData = data;
                setCloudSyncIndicator('saved', 'Firestore Synced ✓');
                return;
              }
              if (data.updatedAt && data.updatedAt === archiveBaseUpdatedAt && !wasDenied) {
                latestMainData = data;
                setCloudSyncIndicator('saved', 'Firestore Synced ✓');
                return;
              }
              try {
                adoptRemoteState(data, latestLogData);
                applyUserIdentityToTree(false);
                setCloudSyncIndicator('saved', 'Firestore Synced ✓');
              } catch (parseErr) {
                console.error('Archive parse error:', parseErr);
              }
            },
            (err) => onDenied(err, 'Firestore onSnapshot error:')
          );
          unsubscribeLog = onSnapshot(
            logRef,
            (docSnap) => {
              if (myGeneration !== authGeneration) return;
              if (!firebaseUser || !firebaseUser.email) return;
              const data = docSnap.exists() ? (docSnap.data() || null) : null;
              if (data && isOwnEchoSnapshot(data)) {
                if (data.updatedAt) logBaseUpdatedAt = data.updatedAt;
                latestLogData = data;
                return;
              }
              if (data && data.updatedAt && data.updatedAt === logBaseUpdatedAt) {
                latestLogData = data;
                return;
              }
              try {
                adoptRemoteState(latestMainData, data);
                applyUserIdentityToTree(false);
                setCloudSyncIndicator('saved', 'Firestore Synced ✓');
              } catch (parseErr) {
                console.error('Change log snapshot parse error:', parseErr);
              }
            },
            (err) => onDenied(err, 'Change log onSnapshot error:')
          );

          applyUserIdentityToTree(true);
        };
        onAuthStateChanged(auth, handleAuthUser);

        // Race authStateReady against a 2.5s ceiling so embedded iframes never hang
        await Promise.race([
          auth.authStateReady(),
          new Promise(resolve => setTimeout(resolve, 2500))
        ]);
        authStateResolved = true;
        renderAll();
      } catch (err) {
        authStateResolved = true;
        console.error('Firebase initialization failed:', err);
        setCloudSyncIndicator('offline', 'Firebase Init Error');
        renderAll();
      }
    }

    function applyUserIdentityToTree(shouldCenter = true) {
      if (!isAuthorizedViewer()) {
        appState = normalizeAppState(createBlankDataset());
        renderAll();
        return;
      }
      const cid = resolveCentralPersonIdForUser();
      const matchedPerson = findPersonByEmailInState(appState, getActiveUserEmail());
      if (matchedPerson && !sessionAuth.displayName) {
        sessionAuth.displayName = getDisplayName(matchedPerson, true);
      }
      if (cid && appState.persons[cid]) {
        appState.centralPersonId = cid;
      }
      const viewRoot = viewRootPersonId(cid);
      if (viewRoot && (!appState.selectedPersonId || !appState.persons[appState.selectedPersonId] || sessionShareFocusId)) {
        appState.selectedPersonId = viewRoot;
      }
      renderAll();
      if (shouldCenter && viewRoot) {
        requestAnimationFrame(() => centerOnPerson(viewRoot, true));
      }
    }

    async function signInWithGooglePopup(forceSelectAccount = false) {
      if (!auth) {
        showToast('Firebase configuration not detected.');
        return;
      }
      if (auth.currentUser && auth.currentUser.isAnonymous) {
        const ok = await upgradeGuestToGoogle();
        if (ok) document.getElementById('modal-google-auth')?.classList.add('hidden');
        return;
      }
      try {
        const provider = new GoogleAuthProvider();
        if (forceSelectAccount) {
          provider.setCustomParameters({ prompt: 'select_account' });
        }
        await signInWithPopup(auth, provider);
        if (authChannel) {
          try { authChannel.postMessage({ type: 'AUTH_UPDATED' }); } catch (e) {}
        }
        document.getElementById('modal-google-auth').classList.add('hidden');
      } catch (err) {
        console.warn('Google popup sign-in error:', err?.code || err);
        if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') {
          showToast('Popup blocked — use Full-Page Google Redirect Sign-In or open in a full tab.');
        } else if (err?.code !== 'auth/popup-closed-by-user') {
          showToast(`Google Sign-In failed: ${err?.message || err?.code}`);
        }
      }
    }

    let handleAuthUser = async () => {};
    let guestSignInAttempted = false;

    // Loads the redacted guest copy for a share-link visitor. The visitor first
    // records the link's token in guestAccess/{uid}; the rules accept that only
    // for a live link, and the guest copy is readable only with a live claim.
    async function enterGuestView(user, token, myGeneration) {
      setCloudSyncIndicator('syncing', 'Opening shared view...');
      try {
        await shareStore.claimToken(user.uid, token);
        // Share-link access log (src/access-log-core.js). Reached only by link visitors,
        // never by family editors. Fire and forget: it never throws and never delays the view.
        let visitStorage = null;
        try { visitStorage = window.localStorage; } catch (e) { visitStorage = null; }
        void recordShareVisit({ store: shareStore, user, token, storage: visitStorage });
        const data = await shareStore.loadGuestView();
        if (myGeneration !== authGeneration) return;
        const st = guestStateFromDoc(data);
        if (!st) throw Object.assign(new Error('The shared view has not been published yet.'), { code: 'not-found' });
        applyGuestState(st, token);
      } catch (err) {
        if (myGeneration !== authGeneration) return;
        console.warn('Share link could not be opened:', err?.code || err);
        if (err?.code === 'permission-denied') forgetGuestToken();
        guestSession = { active: false, token: '', status: err?.code === 'not-found' ? 'not-published' : 'inactive' };
        appState = normalizeAppState(createBlankDataset());
        closeInspector();
        setCloudSyncIndicator('offline', 'Share link inactive');
        renderAll();
      }
    }

    function applyGuestState(st, token) {
      appState = normalizeAppState(st);
      guestSession = { active: true, token, status: 'ok' };
      firestoreAccessDenied = false;
      undoStack = [];
      redoStack = [];
      if (typeof invalidateTreeLayoutCache === 'function') invalidateTreeLayoutCache();
      const fallback = (appState.centralPersonId && appState.persons[appState.centralPersonId]) ? appState.centralPersonId : (Object.keys(appState.persons)[0] || null);
      const cid = viewRootPersonId(fallback);
      appState.centralPersonId = cid;
      appState.selectedPersonId = cid;
      setCloudSyncIndicator('saved', 'Guest view');
      renderAll();
      if (cid) requestAnimationFrame(() => centerOnPerson(cid, true));
    }

    // Anonymous visitor -> Google: link the Google account to the anonymous
    // one (same uid), or sign in to an existing Google account if it is
    // already registered. Either way the normal load runs again, so a family
    // member on the lists gets the full tree.
    async function upgradeGuestToGoogle() {
      if (!auth) { showToast('Firebase configuration not detected.'); return false; }
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        const cur = auth.currentUser;
        if (cur && cur.isAnonymous) {
          try {
            const res = await linkWithPopup(cur, provider);
            try { await res.user.getIdToken(true); } catch (e) {}
            await handleAuthUser(auth.currentUser);
          } catch (err) {
            if (err?.code === 'auth/credential-already-in-use' || err?.code === 'auth/email-already-in-use') {
              const cred = GoogleAuthProvider.credentialFromError(err);
              if (!cred) throw err;
              await signInWithCredential(auth, cred);
            } else {
              throw err;
            }
          }
        } else {
          await signInWithPopup(auth, provider);
        }
        if (authChannel) {
          try { authChannel.postMessage({ type: 'AUTH_UPDATED' }); } catch (e) {}
        }
        return true;
      } catch (err) {
        console.warn('Guest Google sign-in error:', err?.code || err);
        if (err?.code !== 'auth/popup-closed-by-user' && err?.code !== 'auth/cancelled-popup-request') {
          showToast(`Google Sign-In failed: ${err?.message || err?.code}`);
        }
        return false;
      }
    }

    // After an editor's save, refresh the redacted guest copy, but only if the
    // Super Admin has set sharing up (the guest document exists).
    let guestRefreshTimer = null;
    function scheduleGuestViewRefresh(delayMs = 3000) {
      if (guestSession.active || !canEditTree()) return;
      clearTimeout(guestRefreshTimer);
      guestRefreshTimer = setTimeout(() => { refreshGuestViewIfShared(); }, delayMs);
    }
    async function refreshGuestViewIfShared() {
      if (guestSession.active || !canEditTree() || !firebaseUser) return { ok: false, skipped: true };
      try {
        if (!(await shareStore.guestViewExists())) return { ok: true, skipped: true };
        // Preserve the per-link focus already in the guest doc: editors cannot
        // read shareLinks, and a tree save must not drop the stored person.
        const fields = await publishGuestViewWithFocus(shareStore, appState, { updatedAt: new Date().toISOString(), updatedByEmail: getActiveUserEmail(), updatedByUid: firebaseUser.uid });
        return { ok: true, fields };
      } catch (err) {
        console.warn('Guest view refresh skipped:', err?.code || err);
        return { ok: false, error: err };
      }
    }

    // Suggest a change (anyone who cannot edit: guests and View members)
    let suggestPersonId = null;
    function canSuggestChanges() {
      return isAuthorizedViewer() && !canEditTree();
    }
    function hasGoogleEmail() {
      return Boolean(firebaseUser && firebaseUser.email && !firebaseUser.isAnonymous);
    }
    function paintSuggestCurrent() {
      const person = appState.persons[suggestPersonId];
      const field = document.getElementById('suggest-field')?.value || 'given';
      const cur = currentValueForField(person, field);
      const curEl = document.getElementById('suggest-current');
      const wrap = document.getElementById('suggest-current-wrap');
      if (curEl) curEl.textContent = cur || (field === 'other' ? '' : (guestSession.active ? 'not shown in the guest view' : 'not recorded'));
      if (wrap) wrap.classList.toggle('hidden', field === 'other');
      const lbl = document.getElementById('suggest-new-label');
      if (lbl) lbl.textContent = field === 'other' ? 'Describe the change' : 'Proposed value';
    }
    function openSuggestChange(personId) {
      const person = personId ? appState.persons[personId] : null;
      if (!person) return false;
      suggestPersonId = personId;
      const modal = document.getElementById('modal-suggest-change');
      document.getElementById('suggest-person').textContent = 'For ' + getDisplayName(person, true);
      const sel = document.getElementById('suggest-field');
      if (sel && !sel.options.length) {
        SUGGESTION_FIELDS.forEach(f => { const o = document.createElement('option'); o.value = f.key; o.textContent = f.label; sel.appendChild(o); });
      }
      const signedIn = hasGoogleEmail();
      document.getElementById('suggest-signin-step').classList.toggle('hidden', signedIn);
      document.getElementById('suggest-form').classList.toggle('hidden', !signedIn);
      document.getElementById('suggest-from').textContent = signedIn ? ('Sent as ' + getActiveUserEmail()) : '';
      const errEl = document.getElementById('suggest-error');
      errEl.textContent = ''; errEl.classList.add('hidden');
      paintSuggestCurrent();
      modal.classList.remove('hidden');
      return true;
    }
    function closeSuggestChange() {
      document.getElementById('modal-suggest-change')?.classList.add('hidden');
    }
    async function submitSuggestChange() {
      const person = appState.persons[suggestPersonId];
      const field = document.getElementById('suggest-field').value;
      const sgt = buildSuggestion({
        personId: suggestPersonId,
        field,
        oldValue: currentValueForField(person, field),
        newValue: document.getElementById('suggest-new').value,
        note: document.getElementById('suggest-note').value,
        email: hasGoogleEmail() ? getActiveUserEmail() : '',
        uid: firebaseUser && firebaseUser.uid
      });
      const problem = validateSuggestion(sgt);
      const errEl = document.getElementById('suggest-error');
      if (problem) { errEl.textContent = problem; errEl.classList.remove('hidden'); return { ok: false, error: problem }; }
      const btn = document.getElementById('btn-suggest-submit');
      btn.disabled = true;
      try {
        await shareStore.submitSuggestion(sgt);
        closeSuggestChange();
        document.getElementById('suggest-new').value = '';
        document.getElementById('suggest-note').value = '';
        showToast('Thank you. Your suggestion was sent to the family admins for review.');
        return { ok: true, suggestion: sgt };
      } catch (err) {
        errEl.textContent = 'Could not send: ' + (formatFirestoreError(err).text || err?.message || err?.code);
        errEl.classList.remove('hidden');
        return { ok: false, error: err };
      } finally {
        btn.disabled = false;
      }
    }

    function readProposedPersonFromForm() {
      const living = document.getElementById('suggest-rel-living')?.value === 'deceased' ? 'deceased' : 'living';
      return {
        prefix: document.getElementById('suggest-rel-prefix')?.value || '',
        given: document.getElementById('suggest-rel-given')?.value || '',
        surname: document.getElementById('suggest-rel-surname')?.value || '',
        suffix: document.getElementById('suggest-rel-suffix')?.value || '',
        nickname: document.getElementById('suggest-rel-nickname')?.value || '',
        sex: document.getElementById('suggest-rel-sex')?.value || 'U',
        livingStatus: living,
        birthDate: document.getElementById('suggest-rel-birth-date')?.value || '',
        birthPlace: document.getElementById('suggest-rel-birth-place')?.value || '',
        deathDate: living === 'deceased' ? (document.getElementById('suggest-rel-death-date')?.value || '') : '',
        deathPlace: living === 'deceased' ? (document.getElementById('suggest-rel-death-place')?.value || '') : ''
      };
    }
    let relSurnameTouched = false;
    let lastRelPrefill = '';
    function paintRelativePrefill() {
      const deathWrap = document.getElementById('suggest-rel-death-fields');
      if (deathWrap) deathWrap.classList.toggle('hidden', document.getElementById('suggest-rel-living')?.value !== 'deceased');
      const person = appState.persons[suggestPersonId];
      const relation = document.getElementById('suggest-rel-relation')?.value || 'child';
      const surnameEl = document.getElementById('suggest-rel-surname');
      const noteEl = document.getElementById('suggest-rel-prefill-note');
      if (!person || !surnameEl) return;
      const typed = surnameEl.value;
      if (relSurnameTouched && typed && typed !== lastRelPrefill) {
        if (noteEl) { noteEl.textContent = ''; noteEl.classList.add('hidden'); }
        return;
      }
      const pre = applyNamePrefill(person, relation, { ...readProposedPersonFromForm(), surname: '' }, appState);
      lastRelPrefill = pre.surname || '';
      if (!relSurnameTouched || typed === '' || typed === lastRelPrefill) surnameEl.value = lastRelPrefill;
      if (noteEl) {
        const relLbl = (suggestionRelationLabel(relation) || 'relative').toLowerCase();
        noteEl.textContent = lastRelPrefill
          ? ('Last name prefilled as “' + lastRelPrefill + '” for this ' + relLbl + '. You can change it before you send.')
          : '';
        noteEl.classList.toggle('hidden', !lastRelPrefill);
      }
    }
    function resetRelativeForm() {
      ['suggest-rel-prefix','suggest-rel-given','suggest-rel-surname','suggest-rel-suffix','suggest-rel-nickname','suggest-rel-birth-date','suggest-rel-birth-place','suggest-rel-death-date','suggest-rel-death-place','suggest-rel-note'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
      });
      const rel = document.getElementById('suggest-rel-relation'); if (rel) rel.value = 'child';
      const sex = document.getElementById('suggest-rel-sex'); if (sex) sex.value = 'U';
      const liv = document.getElementById('suggest-rel-living'); if (liv) liv.value = 'living';
      relSurnameTouched = false;
      lastRelPrefill = '';
    }
    function paintSuggestAuth(prefix) {
      const signedIn = hasGoogleEmail();
      document.getElementById(prefix + '-signin-step')?.classList.toggle('hidden', signedIn);
      document.getElementById(prefix + '-form')?.classList.toggle('hidden', !signedIn);
      const from = document.getElementById(prefix + '-from');
      if (from) from.textContent = signedIn ? ('Sent as ' + getActiveUserEmail()) : '';
      const errEl = document.getElementById(prefix + '-error');
      if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
    }
    function openSuggestNewRelative(personId) {
      const person = personId ? appState.persons[personId] : null;
      if (!person) return false;
      suggestPersonId = personId;
      const modal = document.getElementById('modal-suggest-relative');
      document.getElementById('suggest-rel-person').textContent = 'Of ' + getDisplayName(person, true);
      resetRelativeForm();
      paintSuggestAuth('suggest-rel');
      paintRelativePrefill();
      modal.classList.remove('hidden');
      return true;
    }
    function closeSuggestNewRelative() {
      document.getElementById('modal-suggest-relative')?.classList.add('hidden');
    }
    async function submitSuggestNewRelative() {
      const s = buildSuggestion({
        personId: suggestPersonId,
        action: 'create',
        relation: document.getElementById('suggest-rel-relation')?.value,
        proposedPerson: readProposedPersonFromForm(),
        note: document.getElementById('suggest-rel-note')?.value || '',
        email: hasGoogleEmail() ? getActiveUserEmail() : '',
        uid: firebaseUser && firebaseUser.uid
      });
      const problem = validateSuggestion(s);
      const errEl = document.getElementById('suggest-rel-error');
      if (problem) { errEl.textContent = problem; errEl.classList.remove('hidden'); return { ok: false, error: problem }; }
      const btn = document.getElementById('btn-suggest-rel-submit');
      btn.disabled = true;
      try {
        await shareStore.submitSuggestion(s);
        closeSuggestNewRelative();
        resetRelativeForm();
        showToast('Thank you. Your suggestion was sent to the family admins for review.');
        return { ok: true, suggestion: s };
      } catch (err) {
        errEl.textContent = 'Could not send: ' + (formatFirestoreError(err).text || err?.message || err?.code);
        errEl.classList.remove('hidden');
        return { ok: false, error: err };
      } finally {
        btn.disabled = false;
      }
    }
    function openSuggestDelete(personId) {
      const person = personId ? appState.persons[personId] : null;
      if (!person) return false;
      suggestPersonId = personId;
      const modal = document.getElementById('modal-suggest-delete');
      document.getElementById('suggest-del-person').textContent = 'Remove ' + getDisplayName(person, true);
      const note = document.getElementById('suggest-del-note');
      if (note) note.value = '';
      paintSuggestAuth('suggest-del');
      modal.classList.remove('hidden');
      return true;
    }
    function closeSuggestDelete() {
      document.getElementById('modal-suggest-delete')?.classList.add('hidden');
    }
    async function submitSuggestDelete() {
      const s = buildSuggestion({
        personId: suggestPersonId,
        action: 'delete',
        note: document.getElementById('suggest-del-note')?.value || '',
        email: hasGoogleEmail() ? getActiveUserEmail() : '',
        uid: firebaseUser && firebaseUser.uid
      });
      const problem = validateSuggestion(s);
      const errEl = document.getElementById('suggest-del-error');
      if (problem) { errEl.textContent = problem; errEl.classList.remove('hidden'); return { ok: false, error: problem }; }
      const btn = document.getElementById('btn-suggest-del-submit');
      btn.disabled = true;
      try {
        await shareStore.submitSuggestion(s);
        closeSuggestDelete();
        const note = document.getElementById('suggest-del-note');
        if (note) note.value = '';
        showToast('Thank you. Your suggestion was sent to the family admins for review.');
        return { ok: true, suggestion: s };
      } catch (err) {
        errEl.textContent = 'Could not send: ' + (formatFirestoreError(err).text || err?.message || err?.code);
        errEl.classList.remove('hidden');
        return { ok: false, error: err };
      } finally {
        btn.disabled = false;
      }
    }

    async function signInWithGoogleRedirectFlow() {
      if (!auth) return;
      try {
        const provider = new GoogleAuthProvider();
        await signInWithRedirect(auth, provider);
      } catch (err) {
        showToast(`Redirect Sign-In failed: ${err?.message || err?.code}`);
      }
    }

    async function signOutGoogleUser() {
      forgetGuestToken();
      guestSession = { active: false, token: '', status: '' };
      pendingSaveState = null;
      undoStack = [];
      redoStack = [];
      uiState.highlightedKinship = null;
      closeInspector();
      appState = normalizeAppState(createBlankDataset());
      purgeLocalCachedRecords();
      if (auth) {
        try {
          await signOut(auth);
        } catch (err) {}
      }
      if (authChannel) {
        try { authChannel.postMessage({ type: 'AUTH_UPDATED' }); } catch (e) {}
      }
      document.getElementById('modal-google-auth').classList.add('hidden');
      renderAll();
      showToast('Signed out of Google Account');
    }

    /* =====================================================================
     * 5. MUTATIONS, UNDO/REDO, CHANGE LOG RESET & DELETE ALL ARCHIVE
     * ===================================================================== */
    function captureDomainSnapshot(stateObj) {
      return deepClone({
        tree: stateObj.tree,
        persons: stateObj.persons,
        families: stateObj.families,
        accessControl: {
          permissions: stateObj.accessControl?.permissions || []
        }
      });
    }

    function logChangeEvent(summary, category, beforeSnap, afterSnap) {
      const role = getEffectiveSessionRole();
      const actorStr = role === 'super_admin'
        ? `Super Admin (${getActiveUserEmail()})`
        : role === 'admin'
          ? `Admin (${getActiveUserEmail()})`
          : `Editor (${getActiveUserEmail() || 'User'})`;
      appendChangeLogEntry(appState, summary, category, beforeSnap, afterSnap, actorStr);
    }

    function commitMutation(summary, mutatorFn, category = 'Tree Data') {
      if (!canEditTree()) {
        showToast('View Access Only: Sign in with an Editor Google account to edit.');
        return false;
      }
      const previousPortraitUrls = collectOurPortraitUrlsFromState(appState);
      const beforeSnap = captureDomainSnapshot(appState);
      try {
        mutatorFn(appState);
      } catch (mutErr) {
        console.error('Edit failed, restoring previous state:', mutErr);
        restoreDomainSnapshot(beforeSnap);
        renderAll();
        showToast('That edit could not be applied.');
        return false;
      }
      undoStack.push(beforeSnap);
      if (undoStack.length > 35) undoStack.shift();
      redoStack = [];
      syncTreeEmailsWithPermissions(appState);
      appState.tree.revision = (appState.tree.revision || 1) + 1;

      const afterSnap = captureDomainSnapshot(appState);
      logChangeEvent(summary, category, beforeSnap, afterSnap);
      const write = persistState(appState);
      scheduleOrphanPortraitCleanup(previousPortraitUrls, write);
      renderAll();
      showToast(summary);
      return true;
    }

    // Restores people/families/permissions/title from a snapshot onto the CURRENT state,
    // keeping the change log, audit log and session fields intact.
    function restoreDomainSnapshot(snap) {
      if (!snap) return;
      appState.tree = deepClone(snap.tree || appState.tree);
      appState.persons = deepClone(snap.persons || {});
      appState.families = deepClone(snap.families || {});
      appState.accessControl = appState.accessControl || { activeSessionRole: 'guest', permissions: [], auditLog: [] };
      appState.accessControl.permissions = deepClone(snap.accessControl?.permissions || []);
      normalizeAppState(appState);
      if (!appState.persons[appState.selectedPersonId]) {
        appState.selectedPersonId = resolveCentralPersonIdForUser();
      }
    }

    function undo() {
      if (!canEditTree() || undoStack.length === 0) return;
      const beforeSnap = captureDomainSnapshot(appState);
      redoStack.push(beforeSnap);
      const prev = undoStack.pop();
      restoreDomainSnapshot(prev);
      const afterSnap = captureDomainSnapshot(appState);
      logChangeEvent('Undo previous tree edit', 'Tree Data', beforeSnap, afterSnap);
      persistState(appState);
      renderAll();
      showToast('Undid last change');
    }

    function redo() {
      if (!canEditTree() || redoStack.length === 0) return;
      const beforeSnap = captureDomainSnapshot(appState);
      undoStack.push(beforeSnap);
      const next = redoStack.pop();
      restoreDomainSnapshot(next);
      const afterSnap = captureDomainSnapshot(appState);
      logChangeEvent('Redo tree edit', 'Tree Data', beforeSnap, afterSnap);
      persistState(appState);
      renderAll();
      showToast('Redid change');
    }

    /* =====================================================================
     * 6. DISPLAY, PRIVACY & RELATIONSHIP HELPERS
     * ===================================================================== */
    function isDeceased(person) {
      return Boolean(person && person.livingStatus === 'deceased');
    }

    function getDeathYear(person) {
      if (!person) return '';
      const deat = (person.events || []).find(e => e && e.type === 'DEAT');
      return deat ? extractYearLabel(deat.date) : '';
    }

    function getDeceasedLabel(person) {
      if (!isDeceased(person)) return '';
      const year = getDeathYear(person);
      return year ? `Deceased ${year}` : 'Deceased';
    }

    function deceasedCornerHtml(person) {
      const label = getDeceasedLabel(person);
      if (!label) return '';
      return `<span class="deceased-corner" title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}"></span>`;
    }

    function paintInspectorNickname(person) {
      const el = document.getElementById('inspector-person-nickname');
      if (!el) return;
      const nick = person ? displayNickname(person, getUiLanguage()) : '';
      if (nick) {
        el.textContent = '"' + nick + '"';
        el.classList.remove('hidden');
      } else {
        el.textContent = '';
        el.classList.add('hidden');
      }
    }

    function getDisplayName(person) {
      return formatDisplayName(person, getUiLanguage());
    }

    function getDisplayNameWithMaiden(person) {
      return formatDisplayNameWithMaiden(person, getUiLanguage());
    }

    function getVitalSummary(person) {
      if (!person) return '';
      const birt = (person.events || []).find(e => e.type === 'BIRT');
      const deat = (person.events || []).find(e => e.type === 'DEAT');
      const parts = [];
      if (birt && birt.date) parts.push(`b. ${birt.date}${birt.place ? ' · ' + birt.place : ''}`);
      if (deat && deat.date) parts.push(`d. ${deat.date}`);
      return parts.join(' | ') || 'Dates unrecorded';
    }

    function getHeaderVitalLine(person) {
      if (!person) return 'Vital details unrecorded';

      const birt = (person.events || []).find(e => e.type === 'BIRT');
      const deat = (person.events || []).find(e => e.type === 'DEAT');

      if (birt && (birt.date || birt.place)) {
        const formattedBirth = birt.date ? formatDisplayDate(birt.date, 'long') : '';
        let ageBadge = '';
        if (birt.date) {
          if (deat && deat.date) {
            const aged = computeAgeYears(birt.date, deat.date);
            if (aged !== null) ageBadge = ` (aged ${aged})`;
          } else if (person.livingStatus === 'living') {
            const ageNow = computeAgeYears(birt.date, null);
            if (ageNow !== null) ageBadge = ` (age ${ageNow})`;
          }
        }
        const segments = [];
        if (formattedBirth) segments.push(`${formattedBirth}${ageBadge}`);
        if (birt.place) segments.push(birt.place);
        return segments.join(' • ');
      }

      if (deat && (deat.date || deat.place)) {
        const dFmt = deat.date ? `Died ${formatDisplayDate(deat.date, 'long')}` : 'Deceased';
        return deat.place ? `${dFmt} • ${deat.place}` : dFmt;
      }

      return 'Vital details unrecorded';
    }

    function getSilhouetteSvgInner(sex) {
      if (sex === 'F') {
        return `<path d="M12 4a3.8 3.8 0 00-3.8 3.8c0 1.4.75 2.62 1.87 3.28-.82.42-1.62 1.04-2.22 1.82-.95 1.24-1.35 2.82-1.35 4.35V19h11v-1.75c0-1.53-.4-3.11-1.35-4.35-.6-.78-1.4-1.4-2.22-1.82A3.79 3.79 0 0015.8 7.8 3.8 3.8 0 0012 4z" />`;
      }
      return `<path d="M12 4a3.75 3.75 0 100 7.5A3.75 3.75 0 0012 4zm0 9c-3.34 0-6.5 1.68-6.5 4.5V19h13v-1.5c0-2.82-3.16-4.5-6.5-4.5z" />`;
    }

    function getCardLifespanLabel(person) {
      if (!person) return '';
      const birt = (person.events || []).find(e => e.type === 'BIRT');
      const deat = (person.events || []).find(e => e.type === 'DEAT');
      const bYear = birt ? extractYearLabel(birt.date) : '';
      const dYear = deat ? extractYearLabel(deat.date) : '';
      if (bYear && dYear) return `${bYear} – ${dYear}`;
      if (bYear) return bYear;
      if (dYear) return `? – ${dYear}`;
      return '';
    }

    // personId -> family indexes (in original order) where they are a partner / a child.
    function buildFamilyIndex(families) {
      const asPartner = new Map();
      const asChild = new Map();
      const add = (map, key, idx) => {
        if (!key) return;
        let list = map.get(key);
        if (!list) { list = []; map.set(key, list); }
        if (list[list.length - 1] !== idx) list.push(idx);
      };
      families.forEach((f, idx) => {
        if (!f) return;
        add(asPartner, f.partner1Id, idx);
        add(asPartner, f.partner2Id, idx);
        (f.children || []).forEach(c => add(asChild, c && c.personId, idx));
      });
      return { asPartner, asChild };
    }

    // Sorted union of two ascending index lists (keeps the original family iteration order).
    function mergeFamilyIndexLists(a, b) {
      a = a || [];
      b = b || [];
      const out = [];
      let i = 0, j = 0;
      while (i < a.length || j < b.length) {
        const next = j >= b.length || (i < a.length && a[i] <= b[j]) ? a[i++] : b[j++];
        if (out[out.length - 1] !== next) out.push(next);
      }
      return out;
    }

    function wouldCreateAncestorCycle(candidateParentId, candidateChildId) {
      if (!candidateParentId || !candidateChildId) return false;
      if (candidateParentId === candidateChildId) return true;
      const visited = new Set([candidateChildId]);
      const queue = [candidateChildId];
      const famList = Object.values(appState.families);
      const famIndex = buildFamilyIndex(famList);
      while (queue.length > 0) {
        const curr = queue.shift();
        (famIndex.asPartner.get(curr) || []).map(i => famList[i]).forEach(f => {
          if (f.partner1Id === curr || f.partner2Id === curr) {
            (f.children || []).forEach(c => {
              if (c.personId && !visited.has(c.personId)) {
                visited.add(c.personId);
                queue.push(c.personId);
              }
            });
          }
        });
      }
      return visited.has(candidateParentId);
    }

    /* =====================================================================
     * 7. SIBLING-PRESERVING, MULTI-SPOUSE LAYERED GENERATIONAL LAYOUT ENGINE
     * ===================================================================== */
    const CARD_W = 188;
    const CARD_H = 104;
    const PARTNER_GAP = 52;
    const MIN_UNIT_GAP = 52;
    // 104px card + 96px gutter: room for the hover pill (~27px) and staggered union buses.
    const LAYER_HEIGHT = 200;
    const TOP_OFFSET = 42;
    const LEFT_SWIMLANE_MARGIN = 172;

    function getFocusPersonId() {
      if (uiState.focusPersonId && appState.persons[uiState.focusPersonId]) return uiState.focusPersonId;
      return resolveCentralPersonIdForUser() || Object.keys(appState.persons)[0] || null;
    }

    function isFocusViewActive() {
      return Boolean(uiState.focusMode && uiState.viewMode === 'canvas');
    }

    // Accordion view: the focused person's ancestors (with each ancestor couple's
    // children shown as closed branches), the focused person's spouses and all of
    // their descendants. Everyone else stays folded until their branch is opened.
    function computeFocusPersonSet(focusId) {
      const persons = appState.persons;
      const partnerFams = {};
      const childFams = {};
      Object.values(appState.families).forEach(f => {
        [f.partner1Id, f.partner2Id].forEach(pid => {
          if (pid) (partnerFams[pid] = partnerFams[pid] || []).push(f);
        });
        (f.children || []).forEach(c => {
          if (c && c.personId) (childFams[c.personId] = childFams[c.personId] || []).push(f);
        });
      });
      const show = new Set();
      if (!focusId || !persons[focusId]) return show;

      const lineage = new Set([focusId]);
      const up = [focusId];
      while (up.length) {
        const cur = up.shift();
        (childFams[cur] || []).forEach(f => {
          [f.partner1Id, f.partner2Id].forEach(pid => {
            if (pid && persons[pid] && !lineage.has(pid)) { lineage.add(pid); up.push(pid); }
          });
        });
      }
      lineage.forEach(id => {
        show.add(id);
        if (id === focusId) return;
        (partnerFams[id] || []).forEach(f => {
          if (!(f.children || []).some(c => lineage.has(c.personId))) return; // other marriages stay folded
          [f.partner1Id, f.partner2Id].forEach(pid => { if (pid && persons[pid]) show.add(pid); });
          (f.children || []).forEach(c => { if (persons[c.personId]) show.add(c.personId); });
        });
      });

      const down = [focusId];
      const seen = new Set([focusId]);
      while (down.length) {
        const cur = down.shift();
        (partnerFams[cur] || []).forEach(f => {
          [f.partner1Id, f.partner2Id].forEach(pid => { if (pid && persons[pid]) show.add(pid); });
          (f.children || []).forEach(c => {
            const k = c.personId;
            if (k && persons[k] && !seen.has(k)) { seen.add(k); show.add(k); down.push(k); }
          });
        });
      }
      return show;
    }

    function isKinshipRouteViewActive() {
      return !!(uiState.highlightedKinship && (uiState.highlightedKinship.pathIds || []).length);
    }

    // People shown in the kinship route view: the computed path, their spouses,
    // and the parents of those people (so a married-in spouse's parents appear).
    // Do not walk further (siblings, off-path descendants, deeper in-law ancestors),
    // or off-path branches would stretch the route again.
    function getRoutePersonIds(kin) {
      const persons = appState.persons || {};
      const out = new Set((kin && kin.pathIds || []).filter(id => persons[id]));
      if (out.size === 0) return out;
      const families = Object.values(appState.families || {});
      const addSpousesOf = (ids) => {
        families.forEach(f => {
          const p1 = f.partner1Id, p2 = f.partner2Id;
          if (!p1 || !p2 || !persons[p1] || !persons[p2]) return;
          if (ids.has(p1) && !ids.has(p2)) ids.add(p2);
          else if (ids.has(p2) && !ids.has(p1)) ids.add(p1);
        });
      };
      const addParentsOf = (ids) => {
        families.forEach(f => {
          const hasChild = (f.children || []).some(c => c.personId && ids.has(c.personId));
          if (!hasChild) return;
          [f.partner1Id, f.partner2Id].forEach(pid => {
            if (pid && persons[pid]) ids.add(pid);
          });
        });
      };
      addSpousesOf(out);
      addParentsOf(out);
      addSpousesOf(out);
      return out;
    }

    // Generations on a kinship route follow the path from the common ancestor:
    // a child is exactly one row below a parent, and a spouse shares the
    // partner's row. In-laws attach around that, without pulling blood-path
    // people to a deeper off-path branch. Unequal branch depths are kept.
    function assignRouteGenerations(persons, families, pathIds) {
      const gen = {};
      const isSpousePair = (a, b) => families.some(f =>
        (f.partner1Id === a && f.partner2Id === b) || (f.partner1Id === b && f.partner2Id === a)
      );
      const isParentOf = (parentId, childId) => families.some(f => {
        if (f.partner1Id !== parentId && f.partner2Id !== parentId) return false;
        return (f.children || []).some(c => c.personId === childId);
      });
      const path = (pathIds || []).filter(id => persons[id]);
      if (path.length) {
        gen[path[0]] = 0;
        for (let i = 1; i < path.length; i++) {
          const prev = path[i - 1], cur = path[i];
          if (isSpousePair(prev, cur)) gen[cur] = gen[prev];
          else if (isParentOf(prev, cur)) gen[cur] = gen[prev] + 1;
          else if (isParentOf(cur, prev)) gen[cur] = gen[prev] - 1;
          else gen[cur] = gen[prev];
        }
      }
      let changed = true;
      for (let guard = 0; changed && guard < 32; guard++) {
        changed = false;
        families.forEach(f => {
          const p1 = f.partner1Id && persons[f.partner1Id] ? f.partner1Id : null;
          const p2 = f.partner2Id && persons[f.partner2Id] ? f.partner2Id : null;
          if (p1 && p2) {
            if (gen[p1] != null && gen[p2] == null) { gen[p2] = gen[p1]; changed = true; }
            else if (gen[p2] != null && gen[p1] == null) { gen[p1] = gen[p2]; changed = true; }
          }
          const kids = (f.children || []).map(c => c.personId).filter(id => persons[id]);
          const assignedParents = [p1, p2].filter(id => id && gen[id] != null);
          kids.forEach(kid => {
            if (gen[kid] == null && assignedParents.length) {
              gen[kid] = Math.max.apply(null, assignedParents.map(id => gen[id])) + 1;
              changed = true;
            }
          });
          const assignedKids = kids.filter(id => gen[id] != null);
          if (assignedKids.length) {
            const childG = Math.min.apply(null, assignedKids.map(id => gen[id]));
            [p1, p2].forEach(pid => {
              if (pid && gen[pid] == null) { gen[pid] = childG - 1; changed = true; }
            });
          }
        });
      }
      Object.keys(persons).forEach(id => { if (gen[id] == null) gen[id] = 0; });
      return gen;
    }

    function getVisiblePersonIdsForLayout() {
      if (isKinshipRouteViewActive()) {
        const route = getRoutePersonIds(uiState.highlightedKinship);
        if (route.size) return route;
      }
      const base = getBaseVisiblePersonIds();
      if (!isFocusViewActive()) return base;
      const focusSet = computeFocusPersonSet(getFocusPersonId());
      const out = new Set();
      base.forEach(id => { if (focusSet.has(id)) out.add(id); });
      if (out.size === 0) base.forEach(id => out.add(id));
      return out;
    }

    function getBaseVisiblePersonIds() {
      const allIds = Object.keys(appState.persons);
      if (allIds.length === 0) return new Set();

      const families = Object.values(appState.families);
      const famIndex = buildFamilyIndex(families);
      const famsOf = (pid) => mergeFamilyIndexLists(famIndex.asPartner.get(pid), famIndex.asChild.get(pid)).map(i => families[i]);
      const hiddenByCollapse = new Set();

      uiState.collapsedAncestorIds.forEach(anchorId => {
        if (!appState.persons[anchorId]) return;
        const queue = [anchorId];
        const seen = new Set([anchorId]);
        while (queue.length > 0) {
          const curr = queue.shift();
          (famIndex.asChild.get(curr) || []).map(i => families[i]).forEach(f => {
            if ((f.children || []).some(c => c.personId === curr)) {
              [f.partner1Id, f.partner2Id].forEach(pid => {
                if (pid && appState.persons[pid] && !seen.has(pid)) {
                  seen.add(pid);
                  hiddenByCollapse.add(pid);
                  queue.push(pid);
                }
              });
            }
          });
        }
      });

      // In focus view the generation depth is measured from the focused person.
      const centralId = (isFocusViewActive() ? getFocusPersonId() : resolveCentralPersonIdForUser()) || allIds[0];

      if (uiState.generationDepth >= 5) {
        return new Set(allIds.filter(id => !hiddenByCollapse.has(id)));
      }

      const relDist = { [centralId]: 0 };
      const queue = [centralId];
      while (queue.length > 0) {
        const curr = queue.shift();
        const d = relDist[curr];
        famsOf(curr).forEach(f => {
          if (f.partner1Id === curr && f.partner2Id && relDist[f.partner2Id] === undefined) {
            relDist[f.partner2Id] = d;
            queue.push(f.partner2Id);
          }
          if (f.partner2Id === curr && f.partner1Id && relDist[f.partner1Id] === undefined) {
            relDist[f.partner1Id] = d;
            queue.push(f.partner1Id);
          }
          if ((f.children || []).some(c => c.personId === curr)) {
            [f.partner1Id, f.partner2Id].forEach(pid => {
              if (pid && relDist[pid] === undefined) {
                relDist[pid] = d - 1;
                queue.push(pid);
              }
            });
          }
          if (f.partner1Id === curr || f.partner2Id === curr) {
            (f.children || []).forEach(c => {
              if (c.personId && relDist[c.personId] === undefined) {
                relDist[c.personId] = d + 1;
                queue.push(c.personId);
              }
            });
          }
        });
      }

      const visible = new Set();
      allIds.forEach(id => {
        if (hiddenByCollapse.has(id)) return;
        const dist = relDist[id];
        if (dist === undefined || Math.abs(dist) <= uiState.generationDepth) {
          visible.add(id);
        }
      });
      return visible;
    }

    // Layout depends only on ids, family structure and view options, so re-use it
    // across the several renders that happen for one interaction.
    let layoutCache = { key: null, value: null };
    function computeTreeLayout() {
      const depth = uiState.generationDepth;
      const key = [
        depth,
        Array.from(uiState.collapsedAncestorIds || []).sort().join(','),
        depth < 5 ? (resolveCentralPersonIdForUser() || '') : '',
        isFocusViewActive() ? `focus:${getFocusPersonId() || ''}` : 'full',
        (uiState.highlightedKinship?.pathIds || []).join(','),
        appState.tree && appState.tree.revision || 0,
        Object.keys(appState.persons || {}).length,
        Object.keys(appState.families || {}).length,
        layoutCache.epoch || 0
      ].join('|');
      if (layoutCache.key === key && layoutCache.value) return layoutCache.value;
      const value = computeTreeLayoutUncached();
      layoutCache = { key, value, epoch: layoutCache.epoch || 0 };
      return value;
    }

    function computeTreeLayoutUncached() {
      const visibleSet = getVisiblePersonIdsForLayout();
      const persons = {};
      visibleSet.forEach(id => {
        if (appState.persons[id]) persons[id] = appState.persons[id];
      });

      const allFamilies = Object.values(appState.families);
      const families = allFamilies.filter(f =>
        (f.partner1Id && persons[f.partner1Id]) || (f.partner2Id && persons[f.partner2Id])
      );
      const personIds = Object.keys(persons);

      const hasAnyParentInFullTree = {};
      const hasHiddenParentBranch = {};
      // People with relatives (parents, partners or children) folded out of view.
      const hasHiddenRelatives = {};
      allFamilies.forEach(f => {
        const partners = [f.partner1Id, f.partner2Id].filter(pid => pid && appState.persons[pid]);
        const kids = (f.children || []).map(c => c.personId).filter(k => k && appState.persons[k]);
        const hiddenPartner = partners.some(pid => !visibleSet.has(pid));
        const hiddenKid = kids.some(k => !visibleSet.has(k));
        partners.forEach(pid => {
          if (visibleSet.has(pid) && (hiddenKid || hiddenPartner)) hasHiddenRelatives[pid] = true;
        });
        if (hiddenPartner) kids.forEach(k => { if (visibleSet.has(k)) hasHiddenRelatives[k] = true; });
      });
      allFamilies.forEach(f => {
        const parents = [f.partner1Id, f.partner2Id].filter(pid => pid && appState.persons[pid]);
        if (parents.length === 0) return;
        (f.children || []).forEach(ch => {
          if (!persons[ch.personId]) return;
          hasAnyParentInFullTree[ch.personId] = true;
          if (parents.some(pid => !visibleSet.has(pid))) {
            hasHiddenParentBranch[ch.personId] = true;
          }
        });
      });

      if (personIds.length === 0) {
        return {
          nodes: {},
          unitsByGen: {},
          familyGutterMap: {},
          hasAnyParentInFullTree,
          hasHiddenParentBranch,
          hasHiddenRelatives,
          maxGen: 0,
          generations: {},
          bounds: { minX: 0, minY: 0, maxX: 960, maxY: 480 }
        };
      }

      const gen = {};
      if (isKinshipRouteViewActive()) {
        const routeGen = assignRouteGenerations(persons, families, uiState.highlightedKinship.pathIds);
        personIds.forEach(id => { gen[id] = routeGen[id] != null ? routeGen[id] : 0; });
      } else {
      personIds.forEach(id => { gen[id] = 0; });

      for (let iter = 0; iter < personIds.length * 2 + 8; iter++) {
        let changed = false;
        families.forEach(fam => {
          const p1 = fam.partner1Id && persons[fam.partner1Id] ? fam.partner1Id : null;
          const p2 = fam.partner2Id && persons[fam.partner2Id] ? fam.partner2Id : null;
          let parentGen = 0;
          if (p1 && p2) {
            parentGen = Math.max(gen[p1], gen[p2]);
            if (gen[p1] !== parentGen) { gen[p1] = parentGen; changed = true; }
            if (gen[p2] !== parentGen) { gen[p2] = parentGen; changed = true; }
          } else if (p1) {
            parentGen = gen[p1];
          } else if (p2) {
            parentGen = gen[p2];
          }

          (fam.children || []).forEach(ch => {
            if (persons[ch.personId] && gen[ch.personId] < parentGen + 1) {
              gen[ch.personId] = parentGen + 1;
              changed = true;
            }
          });
        });
        // Pull parents down to sit directly above their nearest child (e.g. a spouse's
        // parents added later would otherwise float in the top generation).
        families.forEach(fam => {
          let minChild = Infinity;
          (fam.children || []).forEach(ch => {
            if (persons[ch.personId] && gen[ch.personId] < minChild) minChild = gen[ch.personId];
          });
          if (minChild === Infinity) return;
          [fam.partner1Id, fam.partner2Id].forEach(pid => {
            if (pid && persons[pid] && gen[pid] < minChild - 1) {
              gen[pid] = minChild - 1;
              changed = true;
            }
          });
        });
        if (!changed) break;
      }
      }

      const minG = Object.values(gen).reduce((m, v) => (v < m ? v : m), Infinity);
      let maxGen = 0;
      personIds.forEach(id => {
        gen[id] = gen[id] - minG;
        if (gen[id] > maxGen) maxGen = gen[id];
      });

      const childPrimaryFamMap = {};
      const childSiblingIndexMap = {};
      families.forEach((fam, fIdx) => {
        (fam.children || []).forEach((ch, cIdx) => {
          if (!persons[ch.personId]) return;
          if (!childPrimaryFamMap[ch.personId] || ch.linkage === 'biological') {
            childPrimaryFamMap[ch.personId] = { fam, fIdx };
            childSiblingIndexMap[ch.personId] = cIdx;
          }
        });
      });

      /* ---------------------------------------------------------------
       * Family-group ("tidy tree") placement.
       * 1. Spouses in the same generation form one horizontal unit
       *    (a person with several marriages sits between their spouses).
       * 2. Every unit is claimed by exactly one parent unit (the parents of
       *    its first blood member), so each sibling group is laid out as one
       *    block directly beneath its parents' union.
       * 3. Subtrees are packed left-to-right using per-generation contours,
       *    so sibling groups never overlap and stay compact.
       * 4. Unclaimed units (top ancestors, in-law parents) are placed next to
       *    the relatives they connect to, keeping cross-links short.
       * --------------------------------------------------------------- */
      const UNIT_STEP = CARD_W + PARTNER_GAP;
      const FAMILY_GROUP_GAP = MIN_UNIT_GAP + 24;
      const TREE_GAP = MIN_UNIT_GAP * 2;
      const unitsByGen = {};
      const personToUnit = {};
      const allUnits = [];
      const famOrder = new Map(families.map((f, i) => [f, i]));

      const spouseAdj = {};
      const pairFamIdx = {};
      families.forEach((f, i) => {
        const a = f.partner1Id, b = f.partner2Id;
        if (!a || !b || a === b || !persons[a] || !persons[b] || gen[a] !== gen[b]) return;
        spouseAdj[a] = spouseAdj[a] || [];
        spouseAdj[b] = spouseAdj[b] || [];
        if (!spouseAdj[a].includes(b)) spouseAdj[a].push(b);
        if (!spouseAdj[b].includes(a)) spouseAdj[b].push(a);
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (pairFamIdx[key] === undefined) pairFamIdx[key] = { idx: i, p1: a };
      });
      const pairInfo = (a, b) => pairFamIdx[a < b ? `${a}|${b}` : `${b}|${a}`] || { idx: 999999, p1: a };
      const famsByPartner = {};
      families.forEach(f => {
        [f.partner1Id, f.partner2Id].forEach(pid => {
          if (!pid || !persons[pid]) return;
          famsByPartner[pid] = famsByPartner[pid] || [];
          if (!famsByPartner[pid].includes(f)) famsByPartner[pid].push(f);
        });
      });

      const orderChain = (comp) => {
        if (comp.length === 1) return comp.slice();
        const deg = id => (spouseAdj[id] || []).length;
        const edgeCount = comp.reduce((s, id) => s + deg(id), 0) / 2;
        const isPath = edgeCount === comp.length - 1 && comp.every(id => deg(id) <= 2);
        if (isPath) {
          // Start from the end whose marriage is listed first; partner1 on the left for a couple.
          const ends = comp.filter(id => deg(id) === 1);
          ends.sort((x, y) => {
            const ix = pairInfo(x, spouseAdj[x][0]);
            const iy = pairInfo(y, spouseAdj[y][0]);
            if (ix.idx !== iy.idx) return ix.idx - iy.idx;
            return (ix.p1 === x ? 0 : 1) - (iy.p1 === y ? 0 : 1);
          });
          const out = [ends[0] || comp[0]];
          const seen = new Set(out);
          let cur = out[0];
          for (;;) {
            const nxt = (spouseAdj[cur] || []).find(n => !seen.has(n));
            if (!nxt) break;
            out.push(nxt);
            seen.add(nxt);
            cur = nxt;
          }
          comp.forEach(id => { if (!seen.has(id)) out.push(id); });
          return out;
        }
        const hub = comp.slice().sort((x, y) => deg(y) - deg(x))[0];
        const nbs = spouseAdj[hub].slice().sort((x, y) => pairInfo(hub, x).idx - pairInfo(hub, y).idx);
        const out = [nbs[0], hub, ...nbs.slice(1)];
        comp.forEach(id => { if (!out.includes(id)) out.push(id); });
        return out;
      };

      for (let g = 0; g <= maxGen; g++) {
        const genIds = personIds.filter(id => gen[id] === g);
        const visited = new Set();
        const units = [];
        genIds.forEach(startId => {
          if (visited.has(startId)) return;
          const comp = [];
          const q = [startId];
          visited.add(startId);
          while (q.length) {
            const cur = q.shift();
            comp.push(cur);
            (spouseAdj[cur] || []).forEach(n => {
              if (!visited.has(n) && gen[n] === g) { visited.add(n); q.push(n); }
            });
          }
          const chain = orderChain(comp);
          const famSet = new Set();
          chain.forEach(pid => (famsByPartner[pid] || []).forEach(f => famSet.add(f)));
          const ownW = chain.length * CARD_W + Math.max(0, chain.length - 1) * PARTNER_GAP;
          const u = {
            id: `unit_${chain.join('_')}`,
            members: chain,
            famIds: Array.from(famSet).sort((a, b) => famOrder.get(a) - famOrder.get(b)).map(f => f.id),
            ownWidth: ownW,
            subtreeWidth: ownW,
            gen: g,
            order: allUnits.length
          };
          units.push(u);
          allUnits.push(u);
          chain.forEach(mid => { personToUnit[mid] = u; });
        });
        unitsByGen[g] = units;
      }

      // Union centre of a family relative to its unit's left edge.
      const unionRelX = (u, fam) => {
        const idxs = [u.members.indexOf(fam.partner1Id), u.members.indexOf(fam.partner2Id)].filter(i => i >= 0);
        if (idxs.length === 0) return u.ownWidth / 2;
        return (idxs.reduce((s, i) => s + i, 0) / idxs.length) * UNIT_STEP + CARD_W / 2;
      };

      // Claim each unit for one parent unit (blood line = member with most marriages, then left-most).
      const claimedKids = new Map();
      const claimedBy = new Map();
      allUnits.forEach(cu => {
        if (cu.gen === 0) return;
        const candidates = cu.members.slice().sort((a, b) =>
          (spouseAdj[b] || []).length - (spouseAdj[a] || []).length || cu.members.indexOf(a) - cu.members.indexOf(b));
        for (const pid of candidates) {
          const info = childPrimaryFamMap[pid];
          if (!info) continue;
          const fam = info.fam;
          const parentPid = [fam.partner1Id, fam.partner2Id].find(x => x && persons[x] && gen[x] === cu.gen - 1);
          if (!parentPid) continue;
          const pu = personToUnit[parentPid];
          if (!pu || pu === cu) continue;
          if (!claimedKids.has(pu)) claimedKids.set(pu, []);
          claimedKids.get(pu).push({
            unit: cu,
            fam,
            pid,
            famPos: unionRelX(pu, fam),
            famIdx: info.fIdx,
            sib: childSiblingIndexMap[pid] ?? 999999
          });
          claimedBy.set(cu, { unit: pu, fam, pid });
          // Does this child's spouse come from another visible family? Those siblings go to the
          // right end of their sibling group so the in-law family can sit right next to them.
          const list = claimedKids.get(pu);
          list[list.length - 1].inLaw = cu.members.some(m => {
            if (m === pid) return false;
            const mi = childPrimaryFamMap[m];
            if (!mi) return false;
            const mp = [mi.fam.partner1Id, mi.fam.partner2Id].find(x => x && persons[x] && personToUnit[x]);
            return Boolean(mp && personToUnit[mp] !== pu);
          }) ? 1 : 0;
          break;
        }
      });
      claimedKids.forEach(list => list.sort((a, b) =>
        a.famPos - b.famPos || a.famIdx - b.famIdx || a.inLaw - b.inLaw || a.sib - b.sib || a.unit.order - b.unit.order));

      // Returns { contour: Map(gen -> [minX, maxX]), placements: [{unit, x}] } relative to u's left edge = 0.
      function layoutSubtree(u) {
        const kids = claimedKids.get(u) || [];
        const contour = new Map([[u.gen, [0, u.ownWidth]]]);
        if (kids.length === 0) return { contour, placements: [{ unit: u, x: 0 }] };

        // 1) Pack the children's subtrees left-to-right as tightly as their contours allow.
        const accContour = new Map();
        const packed = []; // { k, sub, shift, group }
        const groups = []; // one per family: { fam, famPos, start, centers: [] }
        kids.forEach(k => {
          const sub = layoutSubtree(k.unit);
          const prev = packed[packed.length - 1];
          const newGroup = !prev || prev.k.fam !== k.fam;
          let shift = 0;
          if (prev) {
            const gap = newGroup ? FAMILY_GROUP_GAP : MIN_UNIT_GAP;
            shift = -Infinity;
            sub.contour.forEach(([mn], g) => {
              const r = accContour.get(g);
              if (r) shift = Math.max(shift, r[1] + gap - mn);
            });
            if (shift === -Infinity) shift = prev.shift + prev.k.unit.ownWidth + gap;
          }
          if (newGroup) groups.push({ fam: k.fam, famPos: k.famPos, start: shift, centers: [], weight: 0 });
          const grp = groups[groups.length - 1];
          grp.centers.push(shift + k.unit.members.indexOf(k.pid) * UNIT_STEP + CARD_W / 2);
          grp.weight++;
          packed.push({ k, sub, shift, group: groups.length - 1 });
          sub.contour.forEach(([mn, mx], g) => {
            const r = accContour.get(g);
            accContour.set(g, r ? [Math.min(r[0], mn + shift), Math.max(r[1], mx + shift)] : [mn + shift, mx + shift]);
          });
        });

        // 2) Slide each family's sibling block toward its own union (parents' marriage point),
        //    never closer to the previous block than packing allowed (isotonic regression / PAV).
        const targets = groups.map(gp => {
          const mid = (Math.min(...gp.centers) + Math.max(...gp.centers)) / 2;
          return gp.famPos - mid; // extra shift this block wants
        });
        const pools = [];
        targets.forEach((v, i) => {
          pools.push({ sum: v * groups[i].weight, w: groups[i].weight, from: i, to: i });
          while (pools.length > 1) {
            const q = pools[pools.length - 1];
            const pq = pools[pools.length - 2];
            if (pq.sum / pq.w <= q.sum / q.w) break;
            pools.splice(pools.length - 2, 2, { sum: pq.sum + q.sum, w: pq.w + q.w, from: pq.from, to: q.to });
          }
        });
        const groupDelta = new Array(groups.length).fill(0);
        pools.forEach(pl => { for (let i = pl.from; i <= pl.to; i++) groupDelta[i] = pl.sum / pl.w; });

        const placements = [{ unit: u, x: 0 }];
        packed.forEach(pk => {
          const off = pk.shift + groupDelta[pk.group];
          pk.sub.placements.forEach(pl => placements.push({ unit: pl.unit, x: pl.x + off }));
          pk.sub.contour.forEach(([mn, mx], g) => {
            const r = contour.get(g);
            contour.set(g, r ? [Math.min(r[0], mn + off), Math.max(r[1], mx + off)] : [mn + off, mx + off]);
          });
        });
        return { contour, placements };
      }

      const unitX = new Map();
      const globalRight = new Map(); // gen -> right-most edge placed so far
      const roots = allUnits.filter(u => !claimedBy.has(u));

      // Where a root would ideally sit, based on relatives that are already placed.
      const rootDesiredShift = (root) => {
        const wants = [];
        (claimedKids.get(root) ? [] : root.famIds.map(id => appState.families[id]).filter(Boolean)).forEach(f => {
          (f.children || []).forEach(c => {
            const cu = personToUnit[c.personId];
            if (cu && unitX.has(cu) && gen[c.personId] === root.gen + 1) {
              wants.push(unitX.get(cu) + cu.members.indexOf(c.personId) * UNIT_STEP + CARD_W / 2 - unionRelX(root, f));
            }
          });
        });
        root.members.forEach((pid, idx) => {
          const info = childPrimaryFamMap[pid];
          if (!info) return;
          [info.fam.partner1Id, info.fam.partner2Id].forEach(par => {
            const pu = par && personToUnit[par];
            if (pu && unitX.has(pu)) {
              wants.push(unitX.get(pu) + unionRelX(pu, info.fam) - (idx * UNIT_STEP + CARD_W / 2));
            }
          });
        });
        if (wants.length === 0) return null;
        return wants.reduce((s, v) => s + v, 0) / wants.length;
      };

      const occupied = new Map(); // gen -> [[left, right], ...] of placed units (absolute)
      const fits = (sub, shift) => {
        for (const [g, [mn, mx]] of sub.contour) {
          const list = occupied.get(g);
          if (!list) continue;
          const l = mn + shift - TREE_GAP / 2;
          const r = mx + shift + TREE_GAP / 2;
          for (const [a, b] of list) {
            if (l < b && r > a) return false;
          }
        }
        return true;
      };
      const placeRoot = (root) => {
        const sub = layoutSubtree(root);
        let minShift = -Infinity;
        sub.contour.forEach(([mn], g) => {
          const r = globalRight.get(g);
          if (r !== undefined) minShift = Math.max(minShift, r + TREE_GAP - mn);
        });
        const desired = rootDesiredShift(root);
        let shift;
        if (minShift === -Infinity) {
          shift = desired ?? 0;
        } else if (desired === null) {
          shift = minShift; // unrelated tree: start to the right of everything
        } else if (fits(sub, desired)) {
          shift = desired;
        } else {
          // Nearest free slot (left or right) to where this family wants to be.
          const cands = [minShift];
          sub.contour.forEach(([mn, mx], g) => {
            (occupied.get(g) || []).forEach(([a, b]) => {
              cands.push(b + TREE_GAP - mn, a - TREE_GAP - mx);
            });
          });
          shift = minShift;
          let best = Math.abs(minShift - desired);
          cands.forEach(c => {
            const d = Math.abs(c - desired);
            if (d < best && fits(sub, c)) { best = d; shift = c; }
          });
        }
        sub.placements.forEach(pl => {
          const x = pl.x + shift;
          unitX.set(pl.unit, x);
          if (!occupied.has(pl.unit.gen)) occupied.set(pl.unit.gen, []);
          occupied.get(pl.unit.gen).push([x, x + pl.unit.ownWidth]);
        });
        sub.contour.forEach(([, mx], g) => {
          globalRight.set(g, Math.max(globalRight.get(g) ?? -Infinity, mx + shift));
        });
      };

      const pendingRoots = new Set(roots);
      while (pendingRoots.size > 0) {
        // Prefer a root linked to something already placed (in-laws stay close), otherwise the next in order.
        let next = null;
        let nextDesired = Infinity;
        pendingRoots.forEach(r => {
          const d = rootDesiredShift(r);
          if (d !== null && d < nextDesired) { next = r; nextDesired = d; }
        });
        if (!next) next = pendingRoots.values().next().value;
        pendingRoots.delete(next);
        placeRoot(next);
      }

      const nodePositions = {};
      let minX = Infinity;
      unitX.forEach(x => { if (x < minX) minX = x; });
      const xShift = (LEFT_SWIMLANE_MARGIN + 28) - (isFinite(minX) ? minX : 0);
      allUnits.forEach(u => {
        const left = (unitX.get(u) ?? 0) + xShift;
        u.desiredLeft = left;
        u.members.forEach((pid, idx) => {
          nodePositions[pid] = {
            x: left + idx * UNIT_STEP,
            y: TOP_OFFSET + u.gen * LAYER_HEIGHT,
            gen: u.gen
          };
        });
      });
      Object.keys(unitsByGen).forEach(g => {
        unitsByGen[g].sort((a, b) => a.desiredLeft - b.desiredLeft);
      });

      const familyGutterMap = {};
      for (let g = 0; g <= maxGen; g++) {
        const layerFams = families.filter(f => {
          const p1g = f.partner1Id && nodePositions[f.partner1Id] ? nodePositions[f.partner1Id].gen : null;
          const p2g = f.partner2Id && nodePositions[f.partner2Id] ? nodePositions[f.partner2Id].gen : null;
          const parentLayer = p1g !== null && p2g !== null ? Math.max(p1g, p2g) : (p1g ?? p2g);
          return parentLayer === g && (f.children || []).some(c => nodePositions[c.personId]);
        });

        layerFams.sort((a, b) => {
          const ax = a.partner1Id && nodePositions[a.partner1Id] ? nodePositions[a.partner1Id].x : 0;
          const bx = b.partner1Id && nodePositions[b.partner1Id] ? nodePositions[b.partner1Id].x : 0;
          return ax - bx;
        });

        const gutterTop = TOP_OFFSET + g * LAYER_HEIGHT + CARD_H;
        layerFams.forEach((f, idx) => {
          familyGutterMap[f.id] = gutterTop + 36 + (idx % 5) * 11;
        });
      }

      let maxRight = 960;
      Object.values(nodePositions).forEach(pos => {
        if (pos.x + CARD_W + 90 > maxRight) maxRight = pos.x + CARD_W + 90;
      });

      return {
        nodes: nodePositions,
        unitsByGen,
        familyGutterMap,
        hasAnyParentInFullTree,
        hasHiddenParentBranch,
        hasHiddenRelatives,
        maxGen,
        generations: gen,
        bounds: {
          minX: 0,
          minY: 0,
          maxX: maxRight,
          maxY: (maxGen + 1) * LAYER_HEIGHT + 44
        }
      };
    }

    /* =====================================================================
     * 8. RENDERING: HEADER, SWIMLANES, CONNECTORS, PORTRAIT CARDS & OUTLINE
     * ===================================================================== */
    function renderAll() {
      try { applyConfigToDom(); } catch (e) {}

      updateHeaderControls();
      if (!isAuthorizedViewer()) {
        clearCanvasDomLayers();
        document.getElementById('outline-list-container').innerHTML = '';
        document.getElementById('inspector-body').innerHTML = '';
        return;
      }
      const layout = computeTreeLayout();
      renderVisualCanvas(layout);
      renderAccessibleOutline(layout.generations);
      renderInspector(layout.generations);
      ensureLanguageSwitcher();
      applyI18n(document);
      refreshKinshipBanner();
      applyEditLockUi();
    }

    function updateHeaderControls() {
      const authorized = isAuthorizedViewer();
      const activeEmail = getActiveUserEmail();
      const activeRole = getEffectiveSessionRole();

      document.getElementById('header-tree-title').textContent = authorized
        ? (appState.tree.title || getSiteTitle())
        : getSiteTitle();

      const editable = canEditTree();
      document.getElementById('btn-undo').disabled = !editable || undoStack.length === 0;
      document.getElementById('btn-redo').disabled = !editable || redoStack.length === 0;

      const centralId = authorized ? resolveCentralPersonIdForUser() : null;
      if (authorized) appState.centralPersonId = centralId;
      const centralPerson = centralId ? appState.persons[centralId] : null;

      const accountLabel = activeEmail
        ? (sessionAuth.displayName || (centralPerson ? getDisplayName(centralPerson, true) : activeEmail))
        : 'Sign in with Google';
      document.getElementById('header-google-user-label').textContent = accountLabel;
      const accountBtn = document.getElementById('btn-google-account');
      accountBtn.dataset.signedIn = activeEmail ? 'true' : 'false';

      document.getElementById('gen-depth-main-name').textContent = centralPerson
        ? getDisplayName(centralPerson, true)
        : 'Central Person';

      const depth = uiState.generationDepth;
      document.getElementById('label-gen-depth').textContent = depth >= 5 ? '5+' : String(depth);
      const fillEl = document.getElementById('gen-depth-fill');
      if (fillEl) fillEl.style.width = `${((depth - 1) / 4) * 100}%`;
      document.querySelectorAll('.gen-dot-btn').forEach(dot => {
        const val = parseInt(dot.dataset.setGenDepth, 10);
        if (val === depth) {
          dot.className = 'gen-dot-btn relative z-10 w-5 h-5 rounded-full bg-slate-800 ring-4 ring-slate-200 transition-transform';
        } else if (val < depth) {
          dot.className = 'gen-dot-btn relative z-10 w-3.5 h-3.5 rounded-full bg-slate-700 transition-transform hover:scale-125';
        } else {
          dot.className = 'gen-dot-btn relative z-10 w-3.5 h-3.5 rounded-full bg-slate-300 transition-transform hover:scale-125';
        }
      });

      const authToolbarGroup = document.getElementById('authorized-toolbar-group');
      const headerSearchWrap = document.getElementById('header-search-wrap');
      const viewSwitcherWrap = document.getElementById('view-switcher-wrap');
      const canvasBottomControls = document.getElementById('canvas-bottom-controls');
      const canvasLegendPill = document.getElementById('canvas-legend-pill');
      const adminLinkEl = document.getElementById('link-admin-panel');
      const inspectorBtnEl = document.getElementById('btn-toggle-inspector');
      const badgeEl = document.getElementById('badge-active-role');
      const logMigNotice = document.getElementById('log-migration-notice');
      if (logMigNotice) {
        logMigNotice.classList.toggle('hidden', !(pendingLogMigration && isSuperAdminEmail(getActiveUserEmail())));
      }
      const readonlyBanner = document.getElementById('readonly-banner');
      const readonlyBadge = document.getElementById('readonly-banner-badge');
      const readonlyMsg = document.getElementById('readonly-banner-msg');
      const unauthOverlay = document.getElementById('unauthenticated-overlay');
      const unauthTitle = document.getElementById('unauth-gate-title');
      const unauthSub = document.getElementById('unauth-gate-subtitle');
      const fullTabHint = document.getElementById('btn-open-full-tab-hint');
      const emptyOverlay = document.getElementById('empty-tree-overlay');
      const emptyAddBtn = document.getElementById('btn-empty-add-first');
      const emptyImportLink = document.getElementById('btn-empty-import-admin');
      const emptySubtitle = document.getElementById('empty-tree-subtitle');

      const hasAdminPrivilege = canAccessAdminPanel();
      if (authToolbarGroup) authToolbarGroup.classList.toggle('hidden', !authorized);
      // These carry responsive display classes, so auth state uses its own class
      if (headerSearchWrap) headerSearchWrap.classList.toggle('auth-hidden', !authorized);
      if (viewSwitcherWrap) viewSwitcherWrap.classList.toggle('auth-hidden', !authorized);
      document.getElementById('btn-header-more')?.classList.toggle('auth-hidden', !authorized);
      if (!authorized) {
        headerSearchWrap?.classList.remove('search-open');
        document.getElementById('header-more-menu')?.classList.add('hidden');
      }
      if (canvasBottomControls) canvasBottomControls.classList.toggle('hidden', !authorized);
      if (canvasLegendPill) canvasLegendPill.classList.toggle('auth-hidden', !authorized); // keeps its md:flex (hidden on phones)
      const quietRole = !authorized
        ? (activeRole === 'unauthorized' ? 'Restricted' : 'Signed out')
        : (activeRole === 'super_admin' ? 'Super Admin'
          : activeRole === 'admin' ? 'Admin'
          : activeRole === 'edit' ? 'Edit'
          : 'View');
      if (adminLinkEl) {
        adminLinkEl.classList.toggle('hidden', !hasAdminPrivilege);
        const adminTitle = hasAdminPrivilege ? `Admin panel · ${quietRole}` : 'Admin panel';
        adminLinkEl.setAttribute('title', adminTitle);
        adminLinkEl.setAttribute('aria-label', adminTitle);
        const menuAdmin = document.querySelector('#header-more-menu [data-proxy-for="link-admin-panel"]');
        if (menuAdmin) menuAdmin.setAttribute('title', adminTitle);
      }
      if (inspectorBtnEl) inspectorBtnEl.classList.toggle('hidden', !authorized);
      accountBtn.setAttribute('title', activeEmail ? `Google account · ${quietRole}` : 'Sign in with Google');
      accountBtn.setAttribute('aria-label', activeEmail ? `Google account: ${accountLabel} · ${quietRole}` : 'Sign in with Google');

      if (!authorized) {
        emptyOverlay?.classList.add('hidden');
        unauthOverlay?.classList.remove('hidden');
        const isEmbeddedIframe = window.self !== window.top;
        if (fullTabHint) fullTabHint.classList.toggle('hidden', !isEmbeddedIframe);

        if (guestSession.status === 'opening' || guestSession.status === 'inactive' || guestSession.status === 'not-published' || guestSession.status === 'anon-disabled') {
          badgeEl.textContent = 'Signed out';
          badgeEl.className = 'role-hint text-[9.5px] shrink-0';
          unauthTitle.textContent = guestSession.status === 'opening' ? 'Opening the shared family tree…' : 'This share link is not available';
          unauthSub.textContent = guestSession.status === 'opening' ? 'One moment.'
            : guestSession.status === 'anon-disabled' ? 'Guest links are switched off for this site right now. You can still sign in with an authorized Google Account.'
            : guestSession.status === 'not-published' ? 'The shared view has not been published yet. Ask the family admin to refresh it, or sign in with Google.'
            : 'This link has been turned off or replaced. Ask the family for the current link, or sign in with an authorized Google Account.';
          readonlyBanner.classList.add('hidden');
        } else if (activeRole === 'unauthorized') {
          badgeEl.textContent = 'Restricted';
          badgeEl.className = 'role-hint text-[9.5px] shrink-0';
          unauthTitle.textContent = 'Account Not Yet Authorized';
          unauthSub.textContent = `Signed in as ${activeEmail}. Cloud Firestore denied read access because this Google email is not in authorizedEmails yet. Ask the Super Admin to add your email.`;
          readonlyBadge.textContent = 'Restricted';
          readonlyMsg.textContent = `Signed in as ${activeEmail} — Firestore Security Rules block access until authorized.`;
          readonlyBanner.classList.remove('hidden');
        } else {
          badgeEl.textContent = 'Signed out';
          badgeEl.className = 'role-hint text-[9.5px] shrink-0';
          unauthTitle.textContent = 'Sign In to ' + getSiteTitle();
          unauthSub.textContent = 'No genealogy records are loaded until you sign in with an authorized Google Account.';
          readonlyBanner.classList.add('hidden');
        }
        return;
      }

      unauthOverlay?.classList.add('hidden');
      if (emptyAddBtn) emptyAddBtn.classList.toggle('hidden', !canEditTree());
      if (emptyImportLink) emptyImportLink.classList.toggle('hidden', !hasAdminPrivilege);
      if (emptySubtitle) {
        emptySubtitle.textContent = hasAdminPrivilege
          ? 'Cloud Firestore storage is currently empty. Add your founding person directly or import an existing GEDCOM 5.5.1 / 7.0 file via the Admin Panel.'
          : 'Cloud Firestore storage is currently empty. Click below to add the founding person to begin building your family tree.';
      }

      readonlyBanner.dataset.guest = guestSession.active ? 'true' : 'false';
      const bannerBtn = document.getElementById('btn-banner-signin');
      if (bannerBtn) bannerBtn.textContent = (guestSession.active && !hasGoogleEmail()) ? 'Sign in with Google' : 'Switch Account';
      if (guestSession.active) {
        badgeEl.textContent = 'Guest';
        badgeEl.className = 'role-hint text-[9.5px] shrink-0';
        readonlyBadge.textContent = 'Guest';
        readonlyMsg.textContent = hasGoogleEmail()
          ? `${GUEST_BANNER_TEXT} Signed in as ${activeEmail}, who is not on this tree's access list yet.`
          : GUEST_BANNER_TEXT;
        readonlyBanner.classList.remove('hidden');
      } else if (activeRole === 'super_admin' || activeRole === 'admin') {
        // Role is a tooltip / dot on the single Admin control, not a coloured badge.
        badgeEl.textContent = '';
        badgeEl.className = 'role-hint hidden text-[9.5px] shrink-0';
        readonlyBanner.classList.add('hidden');
      } else if (activeRole === 'edit') {
        badgeEl.textContent = 'Edit';
        badgeEl.className = 'role-hint text-[9.5px] shrink-0';
        readonlyBanner.classList.add('hidden');
      } else {
        badgeEl.textContent = 'View';
        badgeEl.className = 'role-hint text-[9.5px] shrink-0';
        readonlyBadge.textContent = 'View Access';
        readonlyMsg.textContent = `Signed in as ${activeEmail} (Tree Member · View Access). Ask the Super Admin for Edit access if needed.`;
        readonlyBanner.classList.remove('hidden');
      }

      updateFullTreeToggle();
      document.getElementById('btn-view-canvas').setAttribute('aria-pressed', String(uiState.viewMode === 'canvas'));
      document.getElementById('btn-view-list').setAttribute('aria-pressed', String(uiState.viewMode === 'list'));
      const btnCanvas = document.getElementById('btn-view-canvas');
      const btnList = document.getElementById('btn-view-list');
      if (uiState.viewMode === 'canvas') {
        btnCanvas.classList.add('bg-white', 'text-archival-indigo', 'shadow-2xs');
        btnCanvas.classList.remove('text-slate-600');
        btnList.classList.remove('bg-white', 'text-archival-indigo', 'shadow-2xs');
        btnList.classList.add('text-slate-600');
        document.getElementById('canvas-viewport').classList.remove('hidden');
        document.getElementById('outline-viewport').classList.add('hidden');
      } else {
        btnList.classList.add('bg-white', 'text-archival-indigo', 'shadow-2xs');
        btnList.classList.remove('text-slate-600');
        btnCanvas.classList.remove('bg-white', 'text-archival-indigo', 'shadow-2xs');
        btnCanvas.classList.add('text-slate-600');
        document.getElementById('canvas-viewport').classList.add('hidden');
        document.getElementById('outline-viewport').classList.remove('hidden');
      }

    }


    let lastRenderedLayout = null;
    let recullFrame = 0;
    let forceFullCanvasDraw = false;
    const DRAW_OVERSCAN_PX = 420;

    function invalidateTreeLayoutCache() {
      layoutCache = { key: null, value: null, epoch: (layoutCache && layoutCache.epoch || 0) + 1 };
      lastRenderedLayout = null;
    }

    function getTreeViewportRect() {
      const viewport = document.getElementById('canvas-viewport');
      const width = (viewport && viewport.clientWidth) || 960;
      const height = (viewport && viewport.clientHeight) || 640;
      const zoom = uiState.zoom || 1;
      const overscan = DRAW_OVERSCAN_PX / zoom;
      const x0 = ((-uiState.panX) / zoom) - overscan;
      const y0 = ((-uiState.panY) / zoom) - overscan;
      const x1 = ((-uiState.panX + width) / zoom) + overscan;
      const y1 = ((-uiState.panY + height) / zoom) + overscan;
      return { x0, y0, x1, y1, width, height, zoom };
    }

    function shouldCullCanvas(layout) {
      if (forceFullCanvasDraw) return false;
      if (document.body.classList.contains('printing')) return false;
      if (document.body.getAttribute('data-print-scope')) return false;
      const count = layout && layout.nodes ? Object.keys(layout.nodes).length : 0;
      return count >= 40;
    }

    function overlapsView(x, y, w, h, view) {
      if (!view) return true;
      return (x + w) >= view.x0 && x <= view.x1 && (y + h) >= view.y0 && y <= view.y1;
    }

    function segmentOverlapsView(x1, y1, x2, y2, view) {
      if (!view) return true;
      const minX = Math.min(x1, x2);
      const maxX = Math.max(x1, x2);
      const minY = Math.min(y1, y2);
      const maxY = Math.max(y1, y2);
      return overlapsView(minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY), view);
    }

    function scheduleVisibleCanvasRefresh() {
      if (recullFrame) return;
      recullFrame = requestAnimationFrame(() => {
        recullFrame = 0;
        const layout = lastRenderedLayout || computeTreeLayout();
        renderVisualCanvas(layout, { fromRecull: true });
      });
    }

    function measureCanvasRender(opts) {
      const options = opts || {};
      const prevForce = forceFullCanvasDraw;
      if (options.forceFull) forceFullCanvasDraw = true;
      const start = performance.now();
      const layout = computeTreeLayout();
      renderVisualCanvas(layout, { skipRecull: true });
      const ms = performance.now() - start;
      const cards = document.querySelectorAll('[data-person-card]').length;
      const layoutCount = Object.keys(layout.nodes || {}).length;
      forceFullCanvasDraw = prevForce;
      return {
        ms: Math.round(ms * 10) / 10,
        cards,
        layoutCount,
        culled: cards < layoutCount,
        virtualized: shouldCullCanvas(layout) && !options.forceFull
      };
    }


    const canvasDom = {
      nodes: new Map(),
      unions: new Map(),
      edges: new Map()
    };
    let canvasSwimlanesKey = '';
    let canvasJumpKey = '';
    // Cards under an active finger/pen press. iOS Safari keeps sending a touch's
    // events to the element it started on; if a recull removes that element the
    // gesture goes dead, so pinned cards stay in the DOM until the press ends.
    const canvasPinnedNodes = new Set();

    function clearCanvasDomLayers() {
      canvasDom.nodes.clear();
      canvasDom.unions.clear();
      canvasDom.edges.clear();
      canvasSwimlanesKey = '';
      canvasJumpKey = '';
      const swim = document.getElementById('tree-swimlanes-layer');
      const svg = document.getElementById('tree-edges-svg');
      const nodes = document.getElementById('tree-nodes-layer');
      const jump = document.getElementById('gen-jump-bar');
      if (swim) swim.innerHTML = '';
      if (svg) svg.innerHTML = '';
      if (nodes) nodes.innerHTML = '';
      if (jump) jump.innerHTML = '';
    }

    function syncSvgEdge(key, parent, tag, attrs) {
      let el = canvasDom.edges.get(key);
      if (!el || el.tagName.toLowerCase() !== tag) {
        if (el) el.remove();
        el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        el.setAttribute('data-edge-key', key);
        parent.appendChild(el);
        canvasDom.edges.set(key, el);
      }
      Object.keys(attrs).forEach((name) => {
        const value = attrs[name];
        if (value == null || value === false || value === '') {
          if (el.hasAttribute(name)) el.removeAttribute(name);
        } else if (el.getAttribute(name) !== String(value)) {
          el.setAttribute(name, value);
        }
      });
      ['stroke-dasharray', 'class', 'fill'].forEach((name) => {
        if (!Object.prototype.hasOwnProperty.call(attrs, name) && el.hasAttribute(name)) el.removeAttribute(name);
      });
      return el;
    }

    function pruneCanvasMap(map, used) {
      for (const [key, el] of map) {
        if (used.has(key)) continue;
        if (el && canvasPinnedNodes.has(el)) continue;
        if (el && el.remove) el.remove();
        map.delete(key);
      }
    }

    function renderVisualCanvas(layout, renderOpts) {
      renderOpts = renderOpts || {};
      lastRenderedLayout = layout;
      const view = shouldCullCanvas(layout) ? getTreeViewportRect() : null;
      const personIds = Object.keys(layout.nodes);
      const emptyOverlay = document.getElementById('empty-tree-overlay');
      if (Object.keys(appState.persons).length === 0) {
        emptyOverlay.classList.remove('hidden');
        clearCanvasDomLayers();
        return;
      }
      emptyOverlay.classList.add('hidden');

      const svgEl = document.getElementById('tree-edges-svg');
      const nodesLayer = document.getElementById('tree-nodes-layer');
      const swimlanesLayer = document.getElementById('tree-swimlanes-layer');

      const totalWidth = Math.max(layout.bounds.maxX, 1100);
      const totalHeight = Math.max(layout.bounds.maxY, 480);

      svgEl.setAttribute('width', totalWidth);
      svgEl.setAttribute('height', totalHeight);
      svgEl.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);

      const swimKey = `${layout.maxGen}|${totalWidth}|${LAYER_HEIGHT}`;
      if (canvasSwimlanesKey !== swimKey) {
        let swimlanesHtml = '';
        for (let g = 0; g <= layout.maxGen; g++) {
          const topY = g * LAYER_HEIGHT;
          const roman = toRomanNumeral(g + 1);
          const bgClass = g % 2 === 0 ? 'bg-white/65' : 'bg-parchment-100/65';
          const roleSubtitle = g === 0
            ? 'Founding Ancestors'
            : g === layout.maxGen
              ? 'Latest Generation'
              : `Generation ${roman}`;
          swimlanesHtml += `
          <div style="top:${topY}px; left:0; width:${totalWidth}px; height:${LAYER_HEIGHT}px;" class="absolute ${bgClass} border-b border-parchment-200/90">
            <div class="sticky left-0 inline-flex flex-col justify-center h-full px-4 border-r border-parchment-200/80 bg-white/80 backdrop-blur-2xs" style="width:${LEFT_SWIMLANE_MARGIN - 12}px;">
              <span class="text-[11px] font-bold uppercase tracking-wider text-archival-indigo">GEN ${roman}</span>
              <span class="text-[10.5px] text-slate-500 mt-0.5">${escapeHtml(roleSubtitle)}</span>
            </div>
          </div>
        `;
        }
        swimlanesLayer.innerHTML = swimlanesHtml;
        canvasSwimlanesKey = swimKey;
      }

      const jumpKey = String(layout.maxGen);
      if (canvasJumpKey !== jumpKey) {
        let jumpPillsHtml = '';
        for (let g = 0; g <= layout.maxGen; g++) {
          const roman = toRomanNumeral(g + 1);
          jumpPillsHtml += `
          <button type="button" data-jump-gen="${g}" class="px-2 py-1 rounded-lg hover:bg-parchment-100 text-slate-700 hover:text-archival-indigo transition">
            Gen ${roman}
          </button>
        `;
        }
        document.getElementById('gen-jump-bar').innerHTML = jumpPillsHtml;
        canvasJumpKey = jumpKey;
      }

      const childParentFamilies = {};
      Object.values(appState.families).forEach(fam => {
        const p1Valid = fam.partner1Id && layout.nodes[fam.partner1Id];
        const p2Valid = fam.partner2Id && layout.nodes[fam.partner2Id];
        if (!p1Valid && !p2Valid) return;
        (fam.children || []).forEach(c => {
          if (!layout.nodes[c.personId]) return;
          if (!childParentFamilies[c.personId]) childParentFamilies[c.personId] = [];
          childParentFamilies[c.personId].push(fam.id);
        });
      });

      const activePersonIds = new Set(uiState.highlightedKinship ? uiState.highlightedKinship.pathIds : []);
      const usedEdges = new Set();
      const usedUnions = new Set();

      Object.values(appState.families).forEach(fam => {
        const pos1 = fam.partner1Id ? layout.nodes[fam.partner1Id] : null;
        const pos2 = fam.partner2Id ? layout.nodes[fam.partner2Id] : null;
        if (!pos1 && !pos2) return;
        if (view) {
          const xs = [];
          const ys = [];
          if (pos1) { xs.push(pos1.x, pos1.x + CARD_W); ys.push(pos1.y, pos1.y + CARD_H); }
          if (pos2) { xs.push(pos2.x, pos2.x + CARD_W); ys.push(pos2.y, pos2.y + CARD_H); }
          (fam.children || []).forEach(c => {
            const cPos = layout.nodes[c.personId];
            if (!cPos) return;
            xs.push(cPos.x, cPos.x + CARD_W);
            ys.push(cPos.y, cPos.y + CARD_H);
          });
          if (xs.length && !overlapsView(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), view)) return;
        }

        const isKinFamily = activePersonIds.has(fam.partner1Id) && activePersonIds.has(fam.partner2Id);
        let unionX = 0;
        let unionY = 0;

        if (pos1 && pos2) {
          const leftPos = pos1.x <= pos2.x ? pos1 : pos2;
          const rightPos = pos1.x <= pos2.x ? pos2 : pos1;
          const x1 = leftPos.x + CARD_W;
          const x2 = rightPos.x;
          unionY = leftPos.y + CARD_H / 2;
          unionX = (x1 + x2) / 2;

          const lineStyle = unionLineStyle(fam.status);

          if (Math.abs(x2 - x1) <= PARTNER_GAP + 8) {
            const key = 'union-line:' + fam.id;
            usedEdges.add(key);
            syncSvgEdge(key, svgEl, 'line', {
              x1, y1: unionY, x2, y2: unionY,
              stroke: lineStyle.stroke,
              'stroke-width': '1.75',
              'stroke-dasharray': lineStyle.dash,
              class: isKinFamily ? 'kinship-edge-active' : ''
            });
          } else {
            const c1x = leftPos.x + CARD_W / 2;
            const c2x = rightPos.x + CARD_W / 2;
            const archY = leftPos.y - 16;
            unionX = (c1x + c2x) / 2;
            unionY = archY;
            const key = 'union-arch:' + fam.id;
            usedEdges.add(key);
            syncSvgEdge(key, svgEl, 'path', {
              d: `M ${c1x} ${leftPos.y} L ${c1x} ${archY} L ${c2x} ${archY} L ${c2x} ${rightPos.y}`,
              fill: 'none',
              stroke: lineStyle.stroke,
              'stroke-width': '1.6',
              'stroke-dasharray': lineStyle.dash,
              class: isKinFamily ? 'kinship-edge-active' : ''
            });
          }

          const mYear = extractYearLabel(fam.marriageDate);
          const unionSt = normalizeUnionStatus(fam.status);
          const unionTitle = unionSt === 'married'
            ? (mYear ? `Married ${mYear}` : 'Union')
            : unionStatusLabel(unionSt);

          usedUnions.add(fam.id);
          let unionEl = canvasDom.unions.get(fam.id);
          const unionStyle = `left:${unionX - 15}px; top:${unionY - 15}px; width:30px; height:30px;`;
          if (!unionEl) {
            unionEl = document.createElement('div');
            unionEl.setAttribute('data-union-marker', fam.id);
            unionEl.className = 'absolute rounded-full bg-amber-50/95 border border-amber-200 shadow-2xs flex items-center justify-center text-amber-700 z-10 pointer-events-none';
            unionEl.innerHTML = `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
                <circle cx="9.2" cy="12.5" r="4.3" />
                <circle cx="14.8" cy="12.5" r="4.3" />
              </svg>`;
            nodesLayer.appendChild(unionEl);
            canvasDom.unions.set(fam.id, unionEl);
          }
          if (unionEl.getAttribute('style') !== unionStyle) unionEl.setAttribute('style', unionStyle);
          if (unionEl.getAttribute('title') !== unionTitle) unionEl.setAttribute('title', unionTitle);
        } else {
          const singlePos = pos1 || pos2;
          unionX = singlePos.x + CARD_W / 2;
          unionY = singlePos.y + CARD_H;
        }

        const validChildren = (fam.children || []).filter(c => layout.nodes[c.personId]);
        if (validChildren.length > 0) {
          const busY = layout.familyGutterMap[fam.id] || (unionY + 48);
          const stemKey = 'stem:' + fam.id;
          usedEdges.add(stemKey);
          syncSvgEdge(stemKey, svgEl, 'line', {
            x1: unionX, y1: unionY, x2: unionX, y2: busY,
            stroke: '#94A3B8',
            'stroke-width': '1.75'
          });

          const childConnectors = validChildren.map(c => {
            const cPos = layout.nodes[c.personId];
            const pList = childParentFamilies[c.personId] || [fam.id];
            const pIdx = pList.indexOf(fam.id);
            const offsetX = pList.length > 1 ? (pIdx === 0 ? -18 : 18) : 0;
            return {
              childId: c.personId,
              linkage: c.linkage || 'biological',
              cx: cPos.x + CARD_W / 2 + offsetX,
              topY: cPos.y
            };
          });

          const allBusXs = [unionX, ...childConnectors.map(cc => cc.cx)];
          const minBusX = Math.min(...allBusXs);
          const maxBusX = Math.max(...allBusXs);

          if (maxBusX > minBusX) {
            const busKey = 'bus:' + fam.id;
            usedEdges.add(busKey);
            syncSvgEdge(busKey, svgEl, 'line', {
              x1: minBusX, y1: busY, x2: maxBusX, y2: busY,
              stroke: '#94A3B8',
              'stroke-width': '1.75'
            });
          }

          childConnectors.forEach(cc => {
            const lineStyle = linkageLineStyle(cc.linkage);
            const isKinChild = activePersonIds.has(cc.childId) && (activePersonIds.has(fam.partner1Id) || activePersonIds.has(fam.partner2Id));
            const childKey = 'child:' + fam.id + ':' + cc.childId;
            usedEdges.add(childKey);
            syncSvgEdge(childKey, svgEl, 'line', {
              x1: cc.cx, y1: busY, x2: cc.cx, y2: cc.topY,
              stroke: lineStyle.color,
              'stroke-width': '1.75',
              'stroke-dasharray': lineStyle.dashed ? '5,4' : '',
              class: isKinChild ? 'kinship-edge-active' : ''
            });
          });
        }
      });

      pruneCanvasMap(canvasDom.edges, usedEdges);
      pruneCanvasMap(canvasDom.unions, usedUnions);

      const usedNodes = new Set();
      personIds.forEach(id => {
        const p = appState.persons[id];
        const pos = layout.nodes[id];
        if (!pos) return;
        const isSelected = appState.selectedPersonId === id;
        if (view && !isSelected && id !== appState.centralPersonId && !overlapsView(pos.x, pos.y, CARD_W, CARD_H, view)) return;

        const isCentral = appState.centralPersonId === id;
        const isKin = activePersonIds.has(id);
        const displayName = getDisplayName(p);
        // Card name carries the title (Dr. / डॉ.) in the UI language.
        const cardName = nameWithPrefix(p, displayName, getUiLanguage());
        const lifespanStr = getCardLifespanLabel(p);
        const nickStr = displayNickname(p, getUiLanguage());
        const nickLabel = nickStr ? '"' + nickStr + '"' : '';
        const deceasedLabel = getDeceasedLabel(p);
        const cardAria = [cardName, nickLabel, lifespanStr, deceasedLabel].filter(Boolean).join(', ');

        const focusView = isFocusViewActive();
        const isFocusPerson = focusView && id === getFocusPersonId();
        const hasFolded = Boolean(layout.hasHiddenRelatives && layout.hasHiddenRelatives[id]);
        const hasParentBranch = focusView
          ? (hasFolded || (isFocusPerson && Boolean(layout.hasAnyParentInFullTree && layout.hasAnyParentInFullTree[id])))
          : Boolean(layout.hasAnyParentInFullTree && layout.hasAnyParentInFullTree[id]);
        const isBranchCollapsed = focusView
          ? hasFolded && !isFocusPerson
          : (uiState.collapsedAncestorIds.has(id) || Boolean(layout.hasHiddenParentBranch && layout.hasHiddenParentBranch[id]));
        const branchTitle = focusView
          ? (isFocusPerson ? `Close ${displayName}'s branch (go up one level)` : `Open ${displayName}'s branch and close the others`)
          : `Focus on ${displayName}'s branch`;

        const cardBorder = p.sex === 'F'
          ? 'border-rose-300'
          : p.sex === 'M'
            ? 'border-sky-300'
            : 'border-slate-300';

        const avatarRing = p.sex === 'F'
          ? 'border-rose-200 bg-rose-50/60 text-slate-400'
          : p.sex === 'M'
            ? 'border-sky-200 bg-sky-50/60 text-slate-400'
            : 'border-slate-200 bg-slate-100 text-slate-400';

        const portraitUrl = p.photoUrl ? safeImageUrl(p.photoUrl) : '';
        const className = `person-card absolute bg-white border-[1.5px] ${cardBorder} rounded-xl shadow-2xs cursor-pointer flex items-center z-10 ${isSelected ? 'selected' : ''} ${isCentral ? 'central-person' : ''} ${isKin ? 'kinship-highlight' : ''}`;
        const style = `left:${pos.x}px; top:${pos.y}px; width:${CARD_W}px; height:${CARD_H}px;`;
        const sig = [cardName, nickLabel, lifespanStr, deceasedLabel, cardAria, isSelected ? '1' : '0', isCentral ? '1' : '0', isKin ? '1' : '0', hasParentBranch ? '1' : '0', isFocusPerson ? '1' : '0', isBranchCollapsed ? '1' : '0', branchTitle, cardBorder, avatarRing, portraitUrl, p.sex || '', canEditTree() ? '1' : '0'].join('\u0001');
        const inner = `
            ${hasParentBranch ? `
              <button
                type="button"
                data-toggle-ancestor-stub="${escapeAttr(id)}"
                title="${escapeAttr(branchTitle)}"
                aria-label="${escapeAttr(branchTitle)}"
                aria-expanded="${isBranchCollapsed ? 'false' : 'true'}"
                class="absolute -top-[9px] left-1.5 flex items-center gap-1 px-1 py-1 rounded-t transition-transform hover:-translate-y-0.5 z-20 ${isFocusPerson ? 'ring-2 ring-amber-400 rounded' : ''}"
              >
                <span class="w-3.5 h-1.5 rounded-[2px] ${isBranchCollapsed ? 'bg-archival-indigo' : 'bg-slate-400/85'} block"></span>
                <span class="w-3.5 h-1.5 rounded-[2px] ${isBranchCollapsed ? 'bg-archival-indigo' : 'bg-slate-400/85'} block"></span>
              </button>
            ` : ''}

            ${isCentral && !guestSession.active ? `
              <span title="Logged-In Central Person" class="you-badge absolute -top-2.5 px-1.5 py-0.2 rounded-full bg-archival-indigo text-white text-[9px] font-bold uppercase tracking-wider shadow-2xs">
                You
              </span>
            ` : ''}
            ${deceasedCornerHtml(p)}

            <div class="card-avatar rounded-full border ${avatarRing} flex items-center justify-center overflow-hidden shrink-0">
              ${portraitUrl
                ? `<img src="${escapeAttr(portraitUrl)}" alt="" class="w-full h-full object-cover" />`
                : `<svg class="w-7 h-7" viewBox="0 0 24 24" fill="currentColor">${getSilhouetteSvgInner(p.sex)}</svg>`
              }
            </div>

            <div class="card-text w-full min-w-0">
              <div class="card-name font-sans font-semibold text-slate-900" title="${escapeAttr(cardName)}">
                ${escapeHtml(cardName)}
              </div>
              ${nickLabel ? `<div class="card-nickname">${escapeHtml(nickLabel)}</div>` : ''}
              <div class="card-lifespan text-slate-500">
                ${escapeHtml(lifespanStr)}
              </div>
            </div>

            ${canEditTree() ? `
              <button type="button" data-canvas-quick-edit="${escapeAttr(id)}" class="canvas-card-pencil no-print" aria-label="Edit profile" title="Edit profile">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 20h9"></path><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"></path></svg>
              </button>
            ` : ''}
            ${canEditTree() ? `
              <div class="canvas-add-bar no-print" role="group" aria-label="Add relative">
                <div class="canvas-add-bar-inner">
                  <button type="button" data-quick-rel="parent">+Parent</button>
                  <span class="canvas-add-bar-sep" aria-hidden="true">·</span>
                  <button type="button" data-quick-rel="spouse">+Spouse</button>
                  <span class="canvas-add-bar-sep" aria-hidden="true">·</span>
                  <button type="button" data-quick-rel="child">+Child</button>
                  <span class="canvas-add-bar-sep" aria-hidden="true">·</span>
                  <button type="button" data-quick-rel="sibling">+Sibling</button>
                </div>
              </div>
            ` : ''}
          `;

        usedNodes.add(id);
        let el = canvasDom.nodes.get(id);
        if (!el) {
          el = document.createElement('div');
          el.setAttribute('data-person-card', id);
          el.setAttribute('tabindex', '0');
          el.setAttribute('role', 'button');
          nodesLayer.appendChild(el);
          canvasDom.nodes.set(id, el);
          el.dataset.canvasSig = '';
        }
        const appliedClass = className + (canEditTree() && addBarHoverId === id ? ' add-bar-open' : '');
        if (el.className !== appliedClass) el.className = appliedClass;
        if (el.getAttribute('style') !== style) el.setAttribute('style', style);
        if (el.getAttribute('aria-label') !== cardAria) el.setAttribute('aria-label', cardAria);
        if (el.dataset.canvasSig !== sig) {
          el.innerHTML = inner;
          el.dataset.canvasSig = sig;
        }
      });

      pruneCanvasMap(canvasDom.nodes, usedNodes);
      applyCanvasTransform({ skipRecull: true });
    }


    function applyCanvasTransform(opts) {
      const stage = document.getElementById('canvas-stage');
      if (!stage) return;
      stage.style.transform = `translate(${uiState.panX}px, ${uiState.panY}px) scale(${uiState.zoom})`;
      const zoomLabel = document.getElementById('btn-zoom-reset');
      if (zoomLabel) zoomLabel.textContent = `${Math.round(uiState.zoom * 100)}%`;
      if (!opts || !opts.skipRecull) scheduleVisibleCanvasRefresh();
    }

    function fitTreeToScreen() {
      const viewport = document.getElementById('canvas-viewport');
      const layout = computeTreeLayout();
      const personIds = Object.keys(layout.nodes);
      if (personIds.length === 0) return;

      const vw = viewport.clientWidth || 960;
      const vh = viewport.clientHeight || 560;
      const treeW = layout.bounds.maxX - layout.bounds.minX + 32;
      const treeH = layout.bounds.maxY - layout.bounds.minY + 64;

      const scaleX = vw / treeW;
      const scaleY = vh / treeH;
      const optimalZoom = Math.max(0.32, Math.min(1.05, Math.min(scaleX, scaleY)));

      uiState.zoom = optimalZoom;
      uiState.panX = Math.max(12, (vw - (layout.bounds.maxX - layout.bounds.minX) * optimalZoom) / 2);
      uiState.panY = Math.max(24, (vh - (layout.bounds.maxY - layout.bounds.minY) * optimalZoom) / 2);
      applyCanvasTransform();
    }

    // Open one branch (accordion) and smoothly re-centre on it.
    function setFocusPerson(personId, opts = {}) {
      if (!personId || !appState.persons[personId]) return;
      uiState.focusPersonId = personId;
      if (opts.enableFocus) uiState.focusMode = true;
      saveViewPrefs();
      if (opts.render === false) return;
      renderAll();
      centerOnPerson(opts.recenterOn && computeTreeLayout().nodes[opts.recenterOn] ? opts.recenterOn : personId, true);
    }

    function setFullTreeMode(full) {
      uiState.focusMode = !full;
      saveViewPrefs();
      renderAll();
      if (full) {
        fitTreeToScreen();
      } else {
        centerOnPerson(getFocusPersonId(), true);
      }
      const ann = document.getElementById('toast-banner');
      if (ann) showToast(full ? 'Showing the full family tree' : 'Focus view: open a branch with the small tabs on top of a card');
    }

    function updateFullTreeToggle() {
      const btn = document.getElementById('btn-toggle-full-tree');
      const lbl = document.getElementById('lbl-toggle-full-tree');
      if (!btn || !lbl) return;
      const full = !uiState.focusMode;
      btn.setAttribute('aria-pressed', String(full));
      lbl.textContent = full ? 'Focus view' : 'Show full tree';
      btn.title = full ? 'Return to the focused view (one branch open at a time)' : 'Show every branch of the family tree';
    }

    function centerOnPerson(personId, smooth = true) {
      const viewport = document.getElementById('canvas-viewport');
      const layout = computeTreeLayout();
      const pos = layout.nodes[personId];
      if (!pos || !viewport) return;

      const vw = viewport.clientWidth || 960;
      const vh = viewport.clientHeight || 560;
      const stage = document.getElementById('canvas-stage');

      uiState.zoom = Math.max(0.78, Math.min(1.05, uiState.zoom));
      uiState.panX = vw / 2 - (pos.x + CARD_W / 2) * uiState.zoom;
      uiState.panY = vh / 2 - (pos.y + CARD_H / 2) * uiState.zoom;

      if (smooth && stage) {
        stage.classList.add('stage-smooth-pan');
        applyCanvasTransform();
        setTimeout(() => stage.classList.remove('stage-smooth-pan'), 380);
      } else {
        applyCanvasTransform();
      }
    }

    function isTypingOrEditableTarget(el) {
      if (!el || el === document.body || el === document.documentElement) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable) return true;
      return typeof el.closest === 'function' && !!el.closest('[contenteditable]:not([contenteditable="false"])');
    }

    function isModalOrDialogOpen() {
      const nodes = document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"], #modal-google-auth, #modal-dialog, #modal-kinship, #print-tree-modal, #merge-duplicates-modal, #modal-quick-edit');
      for (const el of nodes) {
        if (el.getAttribute('aria-modal') === 'false') continue;
        if (typeof HTMLDialogElement !== 'undefined' && el instanceof HTMLDialogElement && !el.open) continue;
        let hidden = false;
        for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
          if (n.classList && n.classList.contains('hidden')) { hidden = true; break; }
        }
        if (hidden) continue;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        return true;
      }
      return false;
    }

    function goToCentralPerson() {
      const mainId = resolveCentralPersonIdForUser() || appState.centralPersonId;
      if (mainId && uiState.focusMode) setFocusPerson(mainId);
      else if (mainId) centerOnPerson(mainId, true);
      return mainId || null;
    }

    function renderAccessibleOutline(generations) {
      const container = document.getElementById('outline-list-container');
      const persons = Object.values(appState.persons);
      document.getElementById('outline-person-count').textContent = `${persons.length} Individual${persons.length === 1 ? '' : 's'}`;

      if (persons.length === 0) {
        container.innerHTML = `
          <div class="bg-white border border-parchment-300 rounded-2xl p-6 text-center space-y-2 shadow-2xs">
            <div class="font-serif text-base font-semibold text-slate-900">No Individuals in Archive Yet</div>
            <p class="text-xs text-slate-500">Switch to the Tree view to add your first person or import a GEDCOM file from the Admin Panel.</p>
          </div>
        `;
        return;
      }

      const byGen = {};
      persons.forEach(p => {
        const g = generations[p.id] ?? 0;
        if (!byGen[g]) byGen[g] = [];
        byGen[g].push(p);
      });

      const sortedGens = Object.keys(byGen).map(Number).sort((a, b) => a - b);
      container.innerHTML = sortedGens.map(g => {
        const roman = toRomanNumeral(g + 1);
        return `
          <div class="bg-white border border-parchment-300 rounded-2xl p-4 shadow-2xs space-y-2.5">
            <div class="flex items-center justify-between border-b border-parchment-200 pb-2">
              <span class="text-xs font-bold uppercase tracking-wider text-archival-indigo">Generation ${roman}</span>
              <span class="text-[11px] text-slate-500">${byGen[g].length} member${byGen[g].length === 1 ? '' : 's'}</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              ${byGen[g].map(p => `
                <button type="button" data-outline-person="${escapeAttr(p.id)}" class="relative text-left p-2.5 rounded-xl border border-parchment-200 hover:border-archival-indigo hover:bg-parchment-50 transition flex items-center justify-between gap-2">
                  ${deceasedCornerHtml(p)}
                  <div class="min-w-0">
                    <div class="font-semibold text-xs text-slate-900 truncate">${escapeHtml(getDisplayName(p))}</div>
                    <div class="text-[11px] text-slate-500 truncate">${escapeHtml(getVitalSummary(p))}</div>
                  </div>
                  ${p.id === appState.centralPersonId && !guestSession.active ? `<span class="px-1.5 py-0.5 rounded-full bg-archival-indigo text-white text-[9px] font-bold uppercase shrink-0">You</span>` : ''}
                </button>
              `).join('')}
            </div>
          </div>
        `;
      }).join('');
    }

    /* =====================================================================
     * 9. REDESIGNED PERSON PROFILE EXTENSION SHEET
     * ===================================================================== */
    function openInspectorNow(personId, tabName = null) {
      if (!isAuthorizedViewer()) return;
      if (personId && appState.persons[personId]) {
        appState.selectedPersonId = personId;
      }
      if (tabName) uiState.inspectorTab = tabName;
      if (uiState.addWizard && (uiState.inspectorTab !== 'add' || appState.selectedPersonId !== uiState.addWizard.anchorId)) {
        uiState.addWizard = null;
      }
      const drawer = document.getElementById('inspector-drawer');
      if (!uiState.inspectorOpen && document.activeElement && !drawer.contains(document.activeElement)) {
        inspectorReturnFocus = document.activeElement;
      }
      uiState.inspectorOpen = true;
      drawer.classList.remove('translate-x-full');
      drawer.inert = false;
      renderAll();
    }
    function openInspector(personId, tabName = null) {
      const wiz = uiState.addWizard;
      const leavingWizard = Boolean(wiz) && (
        (personId && personId !== wiz.anchorId) || (tabName && tabName !== 'add')
      );
      const leavingDirty = (inspectorEditIsDirty() && (
        (personId && inspectorDirtyPersonId && personId !== inspectorDirtyPersonId)
        || (tabName && tabName !== 'edit')
      )) || (leavingWizard && inspectorAddWizardDirty());
      if (leavingDirty) {
        requestLeaveInspectorEdit().then((ok) => {
          if (ok) openInspectorNow(personId, tabName);
        });
        return;
      }
      openInspectorNow(personId, tabName);
    }

    let inspectorReturnFocus = null;
    function closeInspector() {
      if (unsavedResolver) settleUnsavedDialog(false);
      clearInspectorEditSnapshot();
      uiState.addWizard = null;
      uiState.inspectorOpen = false;
      const drawer = document.getElementById('inspector-drawer');
      const hadFocus = drawer.contains(document.activeElement);
      drawer.classList.add('translate-x-full');
      drawer.inert = true;
      if (hadFocus && inspectorReturnFocus && document.contains(inspectorReturnFocus)) {
        try { inspectorReturnFocus.focus(); } catch (e) {}
      }
      inspectorReturnFocus = null;
    }

    function updateCircleActionActiveState() {
      const modes = ['profile', 'edit', 'add'];
      modes.forEach(m => {
        const el = document.getElementById(`circle-bg-${m}`);
        if (!el) return;
        const active = uiState.inspectorTab === m;
        if (active) {
          el.className = 'w-11 h-11 rounded-full bg-archival-indigo text-white shadow-xs flex items-center justify-center transition';
        } else {
          el.className = 'w-11 h-11 rounded-full bg-stone-100 group-hover:bg-stone-200 text-slate-700 flex items-center justify-center transition';
        }
      });
    }

    function mrGoogleSuggestHtml(mrField, fromName) {
      return `<div class="mt-1" data-mr-google-wrap data-mr-google="${escapeAttr(mrField)}" data-mr-from="${escapeAttr(fromName)}">
                <button type="button" class="p-0 bg-transparent border-0 shadow-none font-normal" data-mr-google-btn>Google सुचवा / Correct with Google</button>
                <div class="mt-1 text-[11px] text-slate-600 hidden" data-mr-google-status role="status"></div>
                <div class="mt-1 flex flex-wrap gap-1" data-mr-google-chips></div>
              </div>`;
    }

    function editSectionFamilyCounts(person) {
      let parents = 0;
      let spouses = 0;
      let children = 0;
      if (!person) return { parents, spouses, children };
      Object.values(appState.families || {}).forEach((f) => {
        if (!f) return;
        if ((f.children || []).some((c) => c && c.personId === person.id)) {
          parents += [f.partner1Id, f.partner2Id].filter((id) => id && appState.persons[id]).length;
        }
        if (f.partner1Id === person.id || f.partner2Id === person.id) {
          const sp = f.partner1Id === person.id ? f.partner2Id : f.partner1Id;
          if (sp && appState.persons[sp]) spouses += 1;
          children += (f.children || []).filter((c) => c && appState.persons[c.personId]).length;
        }
      });
      return { parents, spouses, children };
    }

    function editSummaryCtx(person) {
      return {
        formatDate: (d) => formatDisplayDate(d, 'short'),
        familyCounts: editSectionFamilyCounts(person)
      };
    }

    function editSectionOpenMap() {
      if (!uiState.editSections || typeof uiState.editSections !== 'object') uiState.editSections = { ...DEFAULT_EDIT_SECTIONS_OPEN };
      return uiState.editSections;
    }

    // One click-to-edit section: a read-only summary button, and the form body
    // that only shows while the section is open. Inputs always stay in the DOM so
    // a Save of the whole form keeps untouched sections as-is.
    function editSectionHtml(key, person, editable, bodyHtml) {
      const lang = getUiLanguage();
      const open = Boolean(editable && editSectionOpenMap()[key]);
      const title = wt('sec_' + key, lang);
      const sum = sectionSummary(key, person, lang, editSummaryCtx(person));
      const bodyId = 'osr-sec-' + key;
      const inner = `
                  <span class="osr-sec-title" id="osr-sec-title-${key}">${escapeHtml(title)}</span>
                  <span class="osr-sec-summary${sum.empty ? ' is-empty' : ''}" data-section-summary="${key}">${escapeHtml(sum.text)}</span>`;
      const head = editable
        ? `<button type="button" class="osr-sec-head" data-edit-section-toggle="${key}" aria-expanded="${open ? 'true' : 'false'}" aria-controls="${bodyId}">${inner}
                  <span class="sr-only" data-section-action-label>${escapeHtml(wt(open ? 'closeSection' : 'editSection', lang, { section: title }))}</span>
                  <span class="osr-sec-action" aria-hidden="true" data-section-action-icon>${open ? '⌃' : '✎'}</span>
                </button>`
        : `<div class="osr-sec-head osr-sec-head-static">${inner}</div>`;
      return `
              <section class="osr-sec${open ? ' is-open' : ''}" data-edit-section="${key}" aria-labelledby="osr-sec-title-${key}">
                ${head}
                <div id="${bodyId}" class="osr-sec-body space-y-3${open ? '' : ' hidden'}" data-edit-section-body="${key}" role="group" aria-labelledby="osr-sec-title-${key}">
                  ${bodyHtml}
                </div>
              </section>`;
    }

    // One Marathi spelling box with a single "सुचवा ▾" menu that holds both the
    // transliteration refill and the Google lookup (no link under every box).
    function mrSpellRowHtml({ id, name, from, label, value, disabled, lang, inputClass }) {
      const menuId = id + '-menu';
      return `
                <div class="osr-mr-row" data-mr-google-wrap data-mr-google="${escapeAttr(name)}" data-mr-from="${escapeAttr(from)}">
                  <label class="osr-field-label" for="${id}">${escapeHtml(label)}</label>
                  <div class="flex gap-1 items-stretch">
                    <input id="${id}" name="${escapeAttr(name)}" type="text" lang="mr" autocomplete="off" value="${escapeAttr(value || '')}" ${disabled ? 'disabled' : ''} class="min-w-0 flex-1 ${inputClass}">
                    ${disabled ? '' : `<div class="osr-mr-menu-wrap">
                      <button type="button" class="osr-mr-menu-btn" data-mr-menu-toggle aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}" aria-label="${escapeAttr(wt('suggestMenu', lang, { field: label }))}">${escapeHtml(wt('suggest', lang))}<span aria-hidden="true"> ▾</span></button>
                      <div id="${menuId}" class="osr-mr-menu hidden" role="menu" data-mr-menu>
                        <button type="button" role="menuitem" class="osr-mr-menu-item" data-mr-suggest="${escapeAttr(name)}" data-mr-from="${escapeAttr(from)}">${escapeHtml(wt('suggestAgain', lang))}</button>
                        <button type="button" role="menuitem" class="osr-mr-menu-item" data-mr-google-btn>Google सुचवा / Correct with Google</button>
                      </div>
                    </div>`}
                  </div>
                  <div class="mt-1 text-[11px] text-slate-600 hidden" data-mr-google-status role="status"></div>
                  <div class="mt-1 flex flex-wrap gap-1" data-mr-google-chips></div>
                </div>`;
    }

    function mrPreviewText(givenMr, surnameMr, lang) {
      const t = [givenMr, surnameMr].map((x) => String(x || '').trim()).filter(Boolean).join(' ');
      return t || wt('mrPending', lang);
    }

    // Below the one given-name box: the Marathi spelling as text (boxes behind a
    // link), the surname as text with a pencil, and the optional
    // "Nickname, title & suffix" group, closed until clicked.
    function nameExtrasHtml(cfg) {
      const { idp, lang, disabled, inputClass, values: v, ids, names, withMaiden, withExtraMr } = cfg;
      const open = cfg.open || {};
      const dis = disabled ? 'disabled' : '';
      const esc = escapeHtml;
      const surname = String(v.surname || '').trim();
      const maiden = withMaiden ? String((lang === 'mr' ? v.altNameMr || v.altName : v.altName) || '').trim() : '';
      const surnameShown = String((lang === 'mr' ? v.surnameMr || v.surname : v.surname) || '').trim();
      const mrRows = [
        mrSpellRowHtml({ id: ids.givenMr, name: 'givenMr', from: 'given', label: wt('givenMr', lang), value: v.givenMr, disabled, lang, inputClass }),
        mrSpellRowHtml({ id: ids.surnameMr, name: 'surnameMr', from: 'surname', label: wt('surnameMr', lang), value: v.surnameMr, disabled, lang, inputClass })
      ];
      if (withExtraMr) {
        mrRows.push(mrSpellRowHtml({ id: ids.nicknameMr, name: 'nicknameMr', from: 'nickname', label: lang === 'mr' ? 'मराठी टोपणनाव' : 'Marathi nickname', value: v.nicknameMr, disabled, lang, inputClass }));
        mrRows.push(mrSpellRowHtml({ id: ids.altNameMr, name: 'altNameMr', from: 'altName', label: lang === 'mr' ? 'मराठी माहेरचे आडनाव' : 'Marathi maiden / birth surname', value: v.altNameMr, disabled, lang, inputClass }));
      }
      const prefixOpts = [...PREFIX_SUGGESTIONS[lang === 'mr' ? 'mr' : 'en'], ...PREFIX_SUGGESTIONS[lang === 'mr' ? 'en' : 'mr']];
      const tSum = titlesSummary(v, lang);
      const label = (forId, text) => `<label class="osr-field-label" for="${forId}">${esc(text)}</label>`;
      return `
              <div class="osr-name-extras" data-name-extras="${idp}">
                <p class="osr-mr-preview">
                  <span class="osr-mr-preview-label">${esc(wt('mrSpelling', lang))}:</span>
                  <span lang="mr" data-mr-preview-text>${esc(mrPreviewText(v.givenMr, v.surnameMr, lang))}</span>
                  <button type="button" class="osr-link-btn" data-osr-disclose="mr" aria-expanded="${open.mr ? 'true' : 'false'}" aria-controls="${idp}-mr-block">${esc(wt('editMrSpelling', lang))}</button>
                </p>
                <div id="${idp}-mr-block" class="osr-disclose-block grid grid-cols-1 gap-2${open.mr ? '' : ' hidden'}" data-disclose-block="mr">
                  ${mrRows.join('')}
                </div>
                <div class="osr-surname-line">
                  <span class="osr-inline-label">${esc(wt('surname', lang))}</span>
                  <span class="osr-surname-text${surnameShown ? '' : ' is-empty'}" data-surname-text>${esc(surnameShown || wt('noSurname', lang))}</span>
                  ${maiden ? `<span class="osr-surname-maiden" data-maiden-text>(${esc(wt('maiden', lang))}: ${esc(maiden)})</span>` : ''}
                  <button type="button" class="osr-pencil-btn" data-osr-disclose="surname" aria-expanded="${open.surname ? 'true' : 'false'}" aria-controls="${idp}-surname-block" aria-label="${escapeAttr(wt('editSurname', lang))}" title="${escapeAttr(wt('editSurname', lang))}">✎</button>
                </div>
                <div id="${idp}-surname-block" class="osr-disclose-block grid ${withMaiden ? 'grid-cols-2' : 'grid-cols-1'} gap-2${open.surname ? '' : ' hidden'}" data-disclose-block="surname">
                  <div>${label(ids.surname, wt('surname', lang))}
                    <input id="${ids.surname}" name="${names.surname}" type="text" autocomplete="off" value="${escapeAttr(surname)}" ${dis} class="${inputClass}"></div>
                  ${withMaiden ? `<div>${label(ids.altName, wt('maiden', lang))}
                    <input id="${ids.altName}" name="${names.altName}" type="text" autocomplete="off" value="${escapeAttr(v.altName || '')}" ${dis} class="${inputClass}"></div>` : ''}
                </div>
                <button type="button" class="osr-titles-toggle" data-osr-disclose="titles" aria-expanded="${open.titles ? 'true' : 'false'}" aria-controls="${idp}-titles-block">
                  <span aria-hidden="true" class="osr-titles-plus">${open.titles ? '−' : '+'}</span>
                  <span class="osr-titles-name">${esc(wt('titlesSection', lang))}</span>
                  <span class="osr-titles-summary" data-titles-summary>${esc(tSum)}</span>
                </button>
                <div id="${idp}-titles-block" class="osr-disclose-block grid grid-cols-2 gap-2${open.titles ? '' : ' hidden'}" data-disclose-block="titles" role="group" aria-label="${escapeAttr(wt('titlesSection', lang))}">
                  <div>${label(ids.prefix, wt('prefix', lang))}
                    <input id="${ids.prefix}" name="${names.prefix}" type="text" autocomplete="off" list="${idp}-prefix-options" value="${escapeAttr(v.prefix || '')}" ${dis} class="${inputClass}">
                    <datalist id="${idp}-prefix-options">${prefixOpts.map((o) => `<option value="${escapeAttr(o)}"></option>`).join('')}</datalist></div>
                  <div>${label(ids.suffix, wt('suffix', lang))}
                    <input id="${ids.suffix}" name="${names.suffix}" type="text" autocomplete="off" list="${idp}-suffix-options" value="${escapeAttr(v.suffix || '')}" ${dis} class="${inputClass}">
                    <datalist id="${idp}-suffix-options">${SUFFIX_SUGGESTIONS.map((o) => `<option value="${escapeAttr(o)}"></option>`).join('')}</datalist></div>
                  <div class="col-span-2">${label(ids.nickname, wt('nickname', lang))}
                    <input id="${ids.nickname}" name="${names.nickname}" type="text" autocomplete="off" value="${escapeAttr(v.nickname || '')}" ${dis} class="${inputClass}"></div>
                </div>
              </div>`;
    }

    // Keeps the plain-text lines (Marathi spelling, surname, titles) in step
    // with the boxes. In the edit panel it also fills the Marathi spelling live
    // while it still matches the automatic spelling of the previous English text.
    function refreshNameExtras(form, changedName) {
      if (!form) return;
      const lang = getUiLanguage();
      const val = (n) => { const el = form.querySelector(`[name="${n}"]`); return el ? String(el.value || '') : ''; };
      const isWizard = form.id === 'form-add-wizard';
      if (!isWizard && ['given', 'surname', 'nickname', 'altName'].includes(changedName)) {
        const latinEl = form.querySelector(`[name="${changedName}"]`);
        const mrEl = form.querySelector(`[name="${changedName}Mr"]`);
        if (latinEl && mrEl && mrEl.dataset.mrManual !== '1') {
          const sexEl = form.querySelector('select[name="sex"]');
          const opts = { sex: sexEl ? sexEl.value : '', field: changedName };
          const prevLatin = latinEl.dataset.prevLatin != null ? latinEl.dataset.prevLatin : latinEl.defaultValue;
          const prevAuto = String(prevLatin || '').trim() ? transliterateToMr(String(prevLatin).trim(), opts) : '';
          const cur = String(mrEl.value || '').trim();
          if (!cur || cur === prevAuto) {
            const latin = String(latinEl.value || '').trim();
            mrEl.value = latin ? transliterateToMr(latin, opts) : '';
          }
          latinEl.dataset.prevLatin = latinEl.value;
        }
      }
      const preview = form.querySelector('[data-mr-preview-text]');
      if (preview) preview.textContent = mrPreviewText(val('givenMr'), val('surnameMr'), lang);
      const sText = form.querySelector('[data-surname-text]');
      if (sText) {
        const shown = String((lang === 'mr' ? val('surnameMr') || val('surname') : val('surname')) || '').trim();
        sText.textContent = shown || wt('noSurname', lang);
        sText.classList.toggle('is-empty', !shown);
      }
      const tSum = form.querySelector('[data-titles-summary]');
      if (tSum) {
        const pre = form.querySelector('[name="qePrefix"], [name="prefix"]');
        const suf = form.querySelector('[name="qeSuffix"], [name="suffix"]');
        tSum.textContent = titlesSummary({
          prefix: pre ? pre.value : '', suffix: suf ? suf.value : '',
          nickname: val('nickname'), nicknameMr: val('nicknameMr')
        }, lang);
      }
    }

    function toggleNameDisclosure(btn) {
      const id = btn.getAttribute('aria-controls');
      const block = id ? document.getElementById(id) : null;
      if (!block) return;
      const opening = block.classList.contains('hidden');
      block.classList.toggle('hidden', !opening);
      btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      const key = btn.getAttribute('data-osr-disclose');
      if (key === 'titles') {
        const plus = btn.querySelector('.osr-titles-plus');
        if (plus) plus.textContent = opening ? '−' : '+';
      }
      const wiz = uiState.addWizard;
      if (wiz && btn.closest('#form-add-wizard')) {
        wiz.open = wiz.open || {};
        wiz.open[key] = opening;
      }
      if (opening) {
        const first = block.querySelector('input:not([type="hidden"]):not([disabled])');
        if (first) { try { first.focus(); } catch (e) {} }
      }
    }

    function closeMrMenus(except) {
      document.querySelectorAll('[data-mr-menu]:not(.hidden)').forEach((m) => {
        if (m === except) return;
        m.classList.add('hidden');
        const t = m.parentElement && m.parentElement.querySelector('[data-mr-menu-toggle]');
        if (t) t.setAttribute('aria-expanded', 'false');
      });
    }

    function inspectorEditFormHtml(person, editable) {
      const dis = editable ? '' : 'disabled';
      const lang = getUiLanguage();
      const L = (en, mr) => (lang === 'mr' ? mr : en);
      const inp = 'w-full min-h-[44px] px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-archival-indigo/30 focus:border-archival-indigo';
      const field = (id, name, label, value, extra = '') => `
                <div>
                  <label class="block text-[11px] font-medium text-slate-600 mb-1" for="${id}">${label}</label>
                  <input id="${id}" name="${name}" type="text" value="${escapeAttr(value || '')}" ${dis} ${extra} class="${inp}" />
                </div>`;
      const mrRow = (id, name, from, label, value) => `
                <div>
                  <label class="block text-[11px] font-medium text-slate-600 mb-1" for="${id}">${label}</label>
                  <div class="flex gap-1">
                    <input id="${id}" name="${name}" type="text" lang="mr" value="${escapeAttr(value || '')}" ${dis} class="min-w-0 flex-1 ${inp}" />
                    ${editable ? `<button type="button" class="shrink-0 px-2 py-1 text-[10px] font-semibold text-slate-700 bg-white border border-stone-300 rounded-lg min-h-[44px]" data-mr-suggest="${name}" data-mr-from="${from}" title="Fill from the Latin name">${L('Suggest again', 'पुन्हा सुचवा')}</button>` : ''}
                  </div>
                  ${editable ? mrGoogleSuggestHtml(name, from) : ''}
                </div>`;
      const identityBody = `
              ${field('insp-given', 'given', L('Given Name', 'पहिले नाव'), person.given || '', 'autocomplete="off" aria-required="true"')}
              ${nameExtrasHtml({
                idp: 'insp', lang, disabled: !editable, inputClass: inp,
                values: person,
                ids: { surname: 'insp-surname', altName: 'insp-alt', prefix: 'qe-prefix', suffix: 'qe-suffix', nickname: 'insp-nickname',
                  givenMr: 'insp-given-mr', surnameMr: 'insp-surname-mr', nicknameMr: 'insp-nickname-mr', altNameMr: 'insp-alt-mr' },
                names: { surname: 'surname', altName: 'altName', prefix: 'qePrefix', suffix: 'qeSuffix', nickname: 'nickname' },
                withMaiden: true, withExtraMr: true,
                open: { surname: !String(person.surname || '').trim() }
              })}
              <div>
                <label class="block text-[11px] font-medium text-slate-600 mb-1" for="insp-sex">${L('Sex', 'लिंग')}</label>
                <select id="insp-sex" name="sex" ${dis} class="${inp}">
                  <option value="M" ${person.sex === 'M' ? 'selected' : ''}>${L('Male (M)', 'पुरुष (M)')}</option>
                  <option value="F" ${person.sex === 'F' ? 'selected' : ''}>${L('Female (F)', 'स्त्री (F)')}</option>
                  <option value="U" ${person.sex === 'U' || (person.sex !== 'M' && person.sex !== 'F') ? 'selected' : ''}>${L('Unknown (U)', 'अज्ञात (U)')}</option>
                </select>
              </div>`;
      const birthBody = `
              <div>
                <label class="block text-[11px] font-medium text-slate-600 mb-1">${L('Birth', 'जन्म')}</label>
                <div id="qe-birth-date"></div>
                <input type="hidden" id="qe-birth-date-hidden" name="qeBirthDate" value="">
                <label class="block text-[11px] font-medium text-slate-600 mb-1 mt-2" for="qe-birth-place">${L('Birth place', 'जन्म ठिकाण')}</label>
                <input id="qe-birth-place" name="qeBirthPlace" type="text" autocomplete="off" ${dis} class="${inp}">
              </div>`;
      const statusBody = `
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-[11px] font-medium text-slate-600 mb-1" for="insp-living-status">${L('Living Status', 'जिवंत स्थिती')}</label>
                  <select id="insp-living-status" name="livingStatus" ${dis} class="${inp}">
                    <option value="living" ${normalizeLivingStatus(person.livingStatus) === 'living' ? 'selected' : ''}>${L('Living', 'जिवंत')}</option>
                    <option value="deceased" ${person.livingStatus === 'deceased' ? 'selected' : ''}>${L('Deceased', 'दिवंगत')}</option>
                    <option value="unknown" ${person.livingStatus === 'unknown' ? 'selected' : ''}>${L('Unknown', 'अज्ञात')}</option>
                  </select>
                </div>
              </div>
              <div id="qe-death-fields" class="hidden space-y-2">
                <div>
                  <label class="block text-[11px] font-medium text-slate-600 mb-1">${L('Death', 'मृत्यू')}</label>
                  <div id="qe-death-date"></div>
                </div>
                <label class="block text-[11px] font-medium text-slate-600 mb-1" for="qe-death-place">${L('Death place', 'मृत्यू ठिकाण')}</label>
                <input id="qe-death-place" name="qeDeathPlace" type="text" autocomplete="off" ${dis} class="${inp}">
                <label class="block text-[11px] font-medium text-slate-600 mb-1" for="qe-death-cause">${L('Cause of death', 'मृत्यूचे कारण')}</label>
                <input id="qe-death-cause" name="qeDeathCause" type="text" autocomplete="off" ${dis} class="${inp}">
                <label class="block text-[11px] font-medium text-slate-600 mb-1" for="qe-burial-place">${L('Burial place', 'अंत्यसंस्काराचे ठिकाण')}</label>
                <input id="qe-burial-place" name="qeBurialPlace" type="text" autocomplete="off" ${dis} class="${inp}">
              </div>`;
      const portraitBody = `
              <div>
                <label class="block text-[11px] font-medium text-slate-600 mb-1" for="insp-photo-url">${L('Portrait Photo URL', 'फोटोची लिंक')}</label>
                ${editable ? `<div class="flex flex-wrap gap-1.5 mb-1.5">
                  <button type="button" class="js-photo-camera px-3 py-2 min-h-[44px] rounded-lg bg-white border border-stone-300 text-xs font-semibold text-slate-800" data-i18n="takePhoto">Take photo</button>
                  <button type="button" class="js-photo-gallery px-3 py-2 min-h-[44px] rounded-lg bg-white border border-stone-300 text-xs font-semibold text-slate-800" data-i18n="chooseGallery">Choose from gallery</button>
                </div>` : ''}
                <input id="insp-photo-url" name="photoUrl" type="url" placeholder="https://..." value="${escapeAttr(person.photoUrl || '')}" ${dis} class="${inp}" />
                ${isBlockedImageUrl(person.photoUrl) ? `<p class="text-[11px] text-amber-900 leading-relaxed">${escapeHtml(describeBlockedImageUrl(person.photoUrl))}</p>` : ''}
              </div>
              <div>
                <label class="block text-[11px] font-medium text-slate-600 mb-1" for="insp-bio">${L('Biography', 'चरित्र')}</label>
                <textarea id="insp-bio" name="bio" rows="3" ${dis} class="${inp}">${escapeHtml(person.bio || '')}</textarea>
              </div>`;
      const contactBody = `
              <div id="qe-living-fields">
                <label class="block text-[11px] font-medium text-slate-600 mb-1" for="qe-email">${L('Email', 'ईमेल')}</label>
                <div class="flex flex-wrap gap-2">
                  <input id="qe-email" name="qeEmail" type="email" autocomplete="off" placeholder="relative@example.com" ${dis} class="flex-1 min-w-0 ${inp}">
                  ${editable ? `<button type="button" id="btn-qe-invite" class="px-3 py-2 min-h-[44px] rounded-lg border border-stone-300 text-xs font-semibold text-slate-700 bg-white">Invite to join site</button>` : ''}
                </div>
                <p class="mt-1 text-[11px] text-slate-500">${L('Saves the address on this person and opens a mail draft. Email is not sent automatically.', 'हा पत्ता या व्यक्तीवर जतन होतो आणि मेल मसुदा उघडतो. ईमेल आपोआप पाठवला जात नाही.')}</p>
              </div>`;
      const familyBody = `
              <div id="qe-parents" class="space-y-3"></div>
              <div id="qe-spouses" class="space-y-3"></div>`;
      const open = editSectionOpenMap();
      const openTitles = EDIT_SECTIONS.filter((k) => open[k]).map((k) => wt('sec_' + k, lang));
      return `
          <div class="p-4 space-y-4">
            <form id="form-edit-person-profile" class="bg-stone-50 p-3.5 rounded-2xl border border-stone-200" data-edit-sections>
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-2">${L('Edit Identity &amp; Biography', 'ओळख आणि चरित्र संपादित करा')}</div>
              ${editSectionHtml('identity', person, editable, identityBody)}
              ${editSectionHtml('birth', person, editable, birthBody)}
              ${editSectionHtml('status', person, editable, statusBody)}
              ${editSectionHtml('portrait', person, editable, portraitBody)}
              ${editSectionHtml('contact', person, editable, contactBody)}
              ${editSectionHtml('family', person, editable, familyBody)}
              ${editable ? `
              <div class="osr-savebar${openTitles.length ? '' : ' hidden'}" data-edit-savebar role="group" aria-label="${escapeAttr(L('Save or cancel changes', 'बदल जतन करा किंवा रद्द करा'))}">
                <span class="osr-savebar-hint" data-edit-savebar-hint>${escapeHtml(wt('editing', lang, { sections: openTitles.join(', ') }))}</span>
                <button type="button" class="osr-btn osr-btn-ghost" data-edit-cancel>${escapeHtml(wt('cancel', lang))}</button>
                <button type="submit" class="osr-btn osr-btn-primary" data-edit-save>${escapeHtml(wt('save', lang))}</button>
              </div>` : ''}
            </form>
          </div>`;
    }


    /* ---- Click-to-edit sections in the side-panel Edit tab -------------- */
    const editSectionDefaults = new WeakMap();
    let pendingEditSectionFocus = null;

    function captureEditSectionDefaults() {
      const form = document.getElementById('form-edit-person-profile');
      if (!form) return;
      form.querySelectorAll('input, select, textarea').forEach((el) => {
        editSectionDefaults.set(el, { v: el.value, c: el.checked, m: (el.dataset && el.dataset.mrManual) || '' });
      });
    }

    function editSectionBody(key) {
      return document.querySelector(`#form-edit-person-profile [data-edit-section-body="${key}"]`);
    }

    function editSectionIsDirty(key) {
      const body = editSectionBody(key);
      if (!body) return false;
      return [...body.querySelectorAll('input, select, textarea')].some((el) => {
        const d = editSectionDefaults.get(el);
        if (!d) return false;
        if (el.type === 'radio' || el.type === 'checkbox') return el.checked !== d.c;
        return el.value !== d.v;
      });
    }

    function restoreEditSection(key) {
      const form = document.getElementById('form-edit-person-profile');
      const body = editSectionBody(key);
      if (!form || !body) return;
      body.querySelectorAll('input, select, textarea').forEach((el) => {
        const d = editSectionDefaults.get(el);
        if (!d) return;
        if (el.type === 'radio' || el.type === 'checkbox') el.checked = d.c;
        else el.value = d.v;
        if (el.dataset) {
          if (d.m) el.dataset.mrManual = d.m;
          else delete el.dataset.mrManual;
        }
      });
      body.querySelectorAll('[data-qe-date]').forEach((box) => qeSyncDateUi(box));
      body.querySelectorAll('[data-mr-google-chips]').forEach((box) => { box.innerHTML = ''; });
      body.querySelectorAll('[name="given"], [name="surname"], [name="nickname"], [name="altName"]').forEach((el) => { if (el.dataset) delete el.dataset.prevLatin; });
      refreshNameExtras(form, '');
      syncLivingFields(form);
      qeSyncBirthHidden();
    }

    function paintEditSections(form) {
      if (!form) return;
      const map = editSectionOpenMap();
      const lang = getUiLanguage();
      const openTitles = [];
      form.querySelectorAll('[data-edit-section]').forEach((sec) => {
        const key = sec.getAttribute('data-edit-section');
        const open = Boolean(map[key]);
        const title = wt('sec_' + key, lang);
        if (open) openTitles.push(title);
        sec.classList.toggle('is-open', open);
        sec.querySelector('[data-edit-section-body]')?.classList.toggle('hidden', !open);
        const head = sec.querySelector('[data-edit-section-toggle]');
        if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
        const label = sec.querySelector('[data-section-action-label]');
        if (label) label.textContent = wt(open ? 'closeSection' : 'editSection', lang, { section: title });
        const icon = sec.querySelector('[data-section-action-icon]');
        if (icon) icon.textContent = open ? '⌃' : '✎';
      });
      const bar = form.querySelector('[data-edit-savebar]');
      if (bar) {
        bar.classList.toggle('hidden', openTitles.length === 0);
        const hint = bar.querySelector('[data-edit-savebar-hint]');
        if (hint) hint.textContent = wt('editing', lang, { sections: openTitles.join(', ') });
      }
    }

    function focusFirstField(root) {
      if (!root) return;
      const el = root.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
      if (el) { try { el.focus({ preventScroll: false }); } catch (e) {} }
    }

    async function toggleEditSection(key) {
      if (!canEditTree() || !EDIT_SECTIONS.includes(key)) return;
      const form = document.getElementById('form-edit-person-profile');
      const section = form && form.querySelector(`[data-edit-section="${key}"]`);
      if (!section) return;
      const map = editSectionOpenMap();
      if (map[key]) {
        // Closing an open section is that section's Cancel: the dirty guard applies.
        if (editSectionIsDirty(key)) {
          const discard = await confirmDiscardUnsaved();
          if (!discard) return;
          restoreEditSection(key);
        }
        delete map[key];
        paintEditSections(form);
        const head = section.querySelector('[data-edit-section-toggle]');
        if (head) { try { head.focus(); } catch (e) {} }
        return;
      }
      map[key] = true;
      paintEditSections(form);
      focusFirstField(section.querySelector('[data-edit-section-body]'));
    }

    async function cancelEditSections() {
      const form = document.getElementById('form-edit-person-profile');
      if (!form) return;
      const map = editSectionOpenMap();
      const openKeys = EDIT_SECTIONS.filter((k) => map[k]);
      const dirty = inspectorEditIsDirty() || openKeys.some((k) => editSectionIsDirty(k));
      if (dirty) {
        const discard = await confirmDiscardUnsaved();
        if (!discard) return;
      }
      clearInspectorEditSnapshot();
      uiState.editSections = {};
      pendingEditSectionFocus = openKeys[0] || null;
      renderAll();
    }

    /* ---- Add-person wizard (Add tab and the +Parent/+Spouse/... actions) -- */
    function childSurnameSource(anchor) {
      const fam = Object.values(appState.families || {}).find((f) => f && (f.partner1Id === anchor.id || f.partner2Id === anchor.id));
      const p1 = fam && fam.partner1Id ? appState.persons[fam.partner1Id] : null;
      const p2 = fam && fam.partner2Id ? appState.persons[fam.partner2Id] : null;
      return (p1 && p1.sex === 'M') ? p1 : (p2 && p2.sex === 'M') ? p2 : anchor;
    }

    // Surname smart default for the new relative, Latin and Marathi, using the
    // same rules the tree uses when it creates the person.
    function wizardSurnameDefaults(anchor, relType, sex) {
      if (!anchor) return { surname: '', surnameMr: '' };
      if (relType === 'spouse') {
        const o = applySpouseNameDefaults(anchor, { sex: sex || 'U', surname: '', altName: '' });
        return { surname: o.surname || '', surnameMr: o.surnameMr || '' };
      }
      const surname = relType === 'child'
        ? defaultSurnameForNewChild(anchor, appState, '')
        : String(anchor.surname || '').trim();
      const source = relType === 'child' ? childSurnameSource(anchor) : anchor;
      const scratch = { sex: sex || 'U', surname, altName: '', mrAuto: {} };
      applyMrSurnameRules(scratch, { surname, altName: '' }, { sourcePerson: source });
      return { surname, surnameMr: scratch.surnameMr || '' };
    }

    function openAddWizard(anchorId, relType) {
      const anchor = appState.persons[anchorId];
      if (!anchor || !canEditTree()) return;
      if (!['parent', 'spouse', 'child', 'sibling'].includes(relType)) return;
      const begin = () => {
        const sex = impliedSexForRelation(relType, anchor, appState);
        const names = wizardSurnameDefaults(anchor, relType, sex);
        const wiz = createWizardState(anchorId, relType, {
          sex,
          livingStatus: impliedLivingForRelation(relType, anchor),
          surname: names.surname,
          surnameMr: names.surnameMr
        });
        wiz.presetSurname = names.surname;
        wiz.presetSurnameMr = names.surnameMr;
        wiz.mrOpen = false;
        // Marathi spelling, surname box and titles stay closed until clicked;
        // the surname box opens by itself only when there is no surname to show.
        wiz.open = { mr: false, surname: !String(names.surname || '').trim(), titles: false };
        wiz.needsFocus = true;
        wiz.needsRender = true;
        uiState.addWizard = wiz;
        if (uiState.focusMode) setFocusPerson(anchorId, { render: false });
        openInspectorNow(anchorId, 'add');
      };
      if (uiState.addWizard && addWizardIsDirtyNow()) {
        confirmDiscardUnsaved().then((discard) => {
          if (!discard) return;
          uiState.addWizard = null;
          begin();
        });
        return;
      }
      if (inspectorEditIsDirty()) {
        requestLeaveInspectorEdit().then((ok) => { if (ok) begin(); });
        return;
      }
      begin();
    }

    function addWizardIsDirtyNow() {
      const wiz = uiState.addWizard;
      if (!wiz) return false;
      harvestAddWizard();
      return wizardIsDirty(wiz);
    }

    function harvestAddWizard() {
      const wiz = uiState.addWizard;
      const form = document.getElementById('form-add-wizard');
      if (!wiz || !form || form.getAttribute('data-anchor') !== wiz.anchorId) return wiz;
      const v = wiz.values;
      const el = (n) => form.querySelector(`[name="${n}"]`);
      ['given', 'surname', 'givenMr', 'surnameMr', 'prefix', 'suffix', 'nickname', 'birthPlace', 'photoUrl', 'bio', 'deathPlace', 'deathCause'].forEach((n) => {
        const node = el(n);
        if (node) v[n] = node.value;
      });
      ['givenMr', 'surnameMr'].forEach((n) => {
        const node = el(n);
        if (node && node.dataset && node.dataset.mrManual === '1') v.mrManual[n] = true;
      });
      if (form.querySelector('[data-qe-date="birth"]')) {
        v.birthDate = qeReadDate('birth');
      }
      if (form.querySelector('[data-qe-date="death"]')) v.deathDate = qeReadDate('death');
      return wiz;
    }

    function wizardSummaryCtx() {
      return {
        formatDate: (d) => formatDisplayDate(d, 'short')
      };
    }

    function addWizardStepHtml(step, wiz, index) {
      const lang = getUiLanguage();
      const v = wiz.values;
      const L = (key, vars) => escapeHtml(wt(key, lang, vars));
      const inp = 'osr-input';
      const filled = stepIsFilled(step, v);
      const choice = (attr, value, label, icon, selected) => `
                <button type="button" role="radio" aria-checked="${selected ? 'true' : 'false'}" class="osr-wz-choice${selected ? ' is-selected' : ''}" ${attr}="${value}">
                  ${icon ? `<span class="osr-wz-choice-icon" aria-hidden="true">${icon}</span>` : ''}<span>${escapeHtml(label)}</span>
                </button>`;
      let bodyHtml = '';
      let question = '';
      let showNext = true;
      if (step === 'sex') {
        question = L('wzSexQ');
        bodyHtml = `
              <div class="osr-wz-choices" role="radiogroup" aria-label="${L('wzStep_sex')}">
                ${choice('data-wz-sex', 'M', wt('male', lang), '♂', v.sex === 'M')}
                ${choice('data-wz-sex', 'F', wt('female', lang), '♀', v.sex === 'F')}
                ${choice('data-wz-sex', 'U', wt('unknownSex', lang), '?', v.sex === 'U')}
              </div>
              ${wiz.presetSex && v.sex === wiz.presetSex ? `<p class="osr-wz-hint">${L('wzSuggested')}</p>` : ''}`;
        showNext = filled;
      } else if (step === 'name') {
        const open = wiz.open || {};
        bodyHtml = `
              <div>
                <label class="osr-field-label" for="wz-given">${L('given')}</label>
                <input id="wz-given" name="given" type="text" autocomplete="off" value="${escapeAttr(v.given || '')}" class="${inp}" aria-required="true">
              </div>
              ${nameExtrasHtml({
                idp: 'wz', lang, disabled: false, inputClass: inp, values: v,
                ids: { surname: 'wz-surname', prefix: 'wz-prefix', suffix: 'wz-suffix', nickname: 'wz-nickname', givenMr: 'wz-given-mr', surnameMr: 'wz-surname-mr' },
                names: { surname: 'surname', prefix: 'prefix', suffix: 'suffix', nickname: 'nickname' },
                withMaiden: false, withExtraMr: false,
                open: { mr: Boolean(open.mr), surname: Boolean(open.surname), titles: Boolean(open.titles) }
              })}`;
      } else if (step === 'living') {
        question = L('wzLivingQ');
        bodyHtml = `
              <div class="osr-wz-choices is-compact" role="radiogroup" aria-label="${L('wzStep_living')}">
                ${choice('data-wz-living', 'living', wt('living', lang), '', v.livingStatus === 'living')}
                ${choice('data-wz-living', 'deceased', wt('deceased', lang), '', v.livingStatus === 'deceased')}
                ${choice('data-wz-living', 'unknown', wt('unknownStatus', lang), '', v.livingStatus === 'unknown')}
              </div>
              ${wiz.presetLiving && v.livingStatus === wiz.presetLiving ? `<p class="osr-wz-hint">${L('wzSuggested')}</p>` : ''}`;
        showNext = filled;
      } else if (step === 'dates') {
        question = L('wzDatesQ');
        bodyHtml = `
              <div>
                <span class="osr-field-label" id="wz-birth-date-label">${L('birthDate')}</span>
                <div role="group" aria-labelledby="wz-birth-date-label">${qeDateControlsHtml('birth', v.birthDate || '')}</div>
                <input type="hidden" id="qe-birth-date-hidden" name="qeBirthDate" value="${escapeAttr(v.birthDate || '')}">
              </div>
              <div>
                <label class="osr-field-label" for="wz-birth-place">${L('birthPlace')}</label>
                <input id="wz-birth-place" name="birthPlace" type="text" autocomplete="off" value="${escapeAttr(v.birthPlace || '')}" class="${inp}">
              </div>`;
      } else if (step === 'more') {
        question = L('wzMoreQ');
        bodyHtml = `
              <div>
                <label class="osr-field-label" for="wz-photo">${L('photoUrl')}</label>
                <input id="wz-photo" name="photoUrl" type="url" autocomplete="off" placeholder="https://…" value="${escapeAttr(v.photoUrl || '')}" class="${inp}">
              </div>
              <div>
                <label class="osr-field-label" for="wz-bio">${L('bio')}</label>
                <textarea id="wz-bio" name="bio" rows="3" class="${inp}">${escapeHtml(v.bio || '')}</textarea>
              </div>
              ${v.livingStatus === 'deceased' ? `
              <div data-wz-death>
                <span class="osr-field-label" id="wz-death-date-label">${L('deathDate')}</span>
                <div role="group" aria-labelledby="wz-death-date-label">${qeDateControlsHtml('death', v.deathDate || '')}</div>
                <label class="osr-field-label mt-2" for="wz-death-place">${L('deathPlace')}</label>
                <input id="wz-death-place" name="deathPlace" type="text" autocomplete="off" value="${escapeAttr(v.deathPlace || '')}" class="${inp}">
                <label class="osr-field-label mt-2" for="wz-death-cause">${L('deathCause')}</label>
                <input id="wz-death-cause" name="deathCause" type="text" autocomplete="off" value="${escapeAttr(v.deathCause || '')}" class="${inp}">
              </div>` : ''}`;
      }
      const nextDisabled = step === 'name' && !filled;
      return `
            <li class="osr-wz-step is-active" data-wizard-step="${step}" data-step-state="active" aria-current="step">
              <fieldset class="osr-wz-card">
                <legend class="osr-wz-legend"><span class="osr-wz-num" aria-hidden="true">${index + 1}</span>${L('wzStep_' + step)}</legend>
                ${question ? `<p class="osr-wz-q">${question}</p>` : ''}
                <div class="space-y-3">${bodyHtml}</div>
                <div class="osr-wz-actions">
                  <button type="button" class="osr-btn osr-btn-ghost" data-wz-skip="${step}">${L('skip')}</button>
                  ${showNext ? `<button type="button" class="osr-btn osr-btn-primary" data-wz-next="${step}"${nextDisabled ? ' disabled' : ''}>${L('next')}</button>` : ''}
                </div>
              </fieldset>
            </li>`;
    }

    function addWizardChipHtml(step, wiz) {
      const lang = getUiLanguage();
      const summary = wizardStepSummary(step, wiz, lang, wizardSummaryCtx());
      const skipped = wiz.status[step] === 'skipped' && !stepIsFilled(step, wiz.values);
      const title = wt('wzStep_' + step, lang);
      return `
            <li class="osr-wz-step is-done" data-wizard-step="${step}" data-step-state="${skipped ? 'skipped' : 'done'}">
              <button type="button" class="osr-wz-chip${skipped ? ' is-skipped' : ''}" data-wizard-chip="${step}" aria-label="${escapeAttr(wt('stepDone', lang, { step: title, summary }))}">
                <span class="osr-wz-chip-check" aria-hidden="true">${skipped ? '–' : '✓'}</span>
                <span class="osr-wz-chip-label">${escapeHtml(title)}</span>
                <span class="osr-wz-chip-text" data-wizard-summary="${step}">${escapeHtml(summary)}</span>
                <span class="osr-wz-chip-edit" aria-hidden="true">✎</span>
              </button>
            </li>`;
    }

    function addWizardHtml(wiz, anchor) {
      const lang = getUiLanguage();
      const canSave = canSaveWizard(wiz);
      const steps = visibleSteps(wiz).map(({ step, mode }) => (mode === 'active'
        ? addWizardStepHtml(step, wiz, WIZARD_STEPS.indexOf(step))
        : addWizardChipHtml(step, wiz))).join('');
      return `
          <div class="p-4">
            <form id="form-add-wizard" class="osr-wz" data-add-wizard="${escapeAttr(wiz.relType)}" data-anchor="${escapeAttr(wiz.anchorId)}" data-lang="${escapeAttr(lang)}" aria-labelledby="osr-wz-title" novalidate>
              <h3 id="osr-wz-title" class="osr-wz-title">${escapeHtml(wt('wzTitle_' + wiz.relType, lang))}</h3>
              <p class="osr-wz-sub">${escapeHtml(wt('wzFor', lang, { name: getDisplayName(anchor) }))}</p>
              <input type="hidden" name="wzSex" value="${escapeAttr(wiz.values.sex || '')}">
              <ol class="osr-wz-steps" aria-label="${escapeAttr(wt('wizardRegion', lang))}">${steps}</ol>
              <div class="osr-savebar" data-wz-savebar role="group" aria-label="${escapeAttr(wt('save', lang))}">
                <span class="osr-savebar-hint" data-wz-save-hint aria-live="polite">${escapeHtml(wt(canSave ? 'saveReady' : 'saveNeedsName', lang))}</span>
                <button type="button" class="osr-btn osr-btn-ghost" data-wz-cancel>${escapeHtml(wt('cancel', lang))}</button>
                <button type="button" class="osr-btn osr-btn-primary" data-wz-save${canSave ? '' : ' disabled'}>${escapeHtml(wt('save', lang))}</button>
              </div>
            </form>
          </div>`;
    }

    function renderAddWizardInto(body, anchor) {
      const wiz = uiState.addWizard;
      if (!wiz || !body) return;
      const existing = document.getElementById('form-add-wizard');
      if (existing && body.contains(existing) && existing.getAttribute('data-anchor') === wiz.anchorId
        && existing.getAttribute('data-lang') === getUiLanguage() && !wiz.needsRender) {
        applyEditLockUi();
        return;
      }
      harvestAddWizard();
      wiz.needsRender = false;
      body.innerHTML = addWizardHtml(wiz, anchor);
      applyEditLockUi();
      if (wiz.needsFocus) {
        wiz.needsFocus = false;
        const step = wiz.focusStep;
        const li = step ? body.querySelector(`[data-wizard-step="${step}"][data-step-state="active"]`) : null;
        if (li) {
          const target = li.querySelector('.osr-wz-choice.is-selected') || li.querySelector('input:not([type="hidden"]), select, textarea, button');
          if (target) { try { target.focus({ preventScroll: false }); } catch (e) {} }
        } else {
          const save = body.querySelector('[data-wz-save]');
          if (save) { try { save.focus(); } catch (e) {} }
        }
      }
    }

    function rerenderAddWizard() {
      const wiz = uiState.addWizard;
      const body = document.getElementById('inspector-body');
      const anchor = wiz && appState.persons[wiz.anchorId];
      if (!wiz || !body || !anchor) return;
      harvestAddWizard();
      wiz.needsRender = true;
      wiz.needsFocus = true;
      renderAddWizardInto(body, anchor);
    }

    function paintAddWizardControls() {
      const wiz = uiState.addWizard;
      const form = document.getElementById('form-add-wizard');
      if (!wiz || !form) return;
      const lang = getUiLanguage();
      const canSave = canSaveWizard(wiz);
      const save = form.querySelector('[data-wz-save]');
      if (save) save.disabled = !canSave;
      const hint = form.querySelector('[data-wz-save-hint]');
      if (hint) hint.textContent = wt(canSave ? 'saveReady' : 'saveNeedsName', lang);
      const next = form.querySelector('[data-wz-next="name"]');
      if (next) next.disabled = !stepIsFilled('name', wiz.values);
    }

    function wizardSetSex(sex) {
      const wiz = uiState.addWizard;
      if (!wiz) return;
      harvestAddWizard();
      wiz.values.sex = sex;
      if (wiz.relType === 'spouse' && !wiz.touched.surname) {
        const anchor = appState.persons[wiz.anchorId];
        const names = wizardSurnameDefaults(anchor, 'spouse', sex);
        wiz.values.surname = names.surname;
        wiz.presetSurname = names.surname;
        if (!wiz.touched.surnameMr) { wiz.values.surnameMr = names.surnameMr; wiz.presetSurnameMr = names.surnameMr; }
      }
      completeStep(wiz, 'sex', 'filled');
      rerenderAddWizard();
    }

    function wizardSetLiving(status) {
      const wiz = uiState.addWizard;
      if (!wiz) return;
      harvestAddWizard();
      wiz.values.livingStatus = status;
      completeStep(wiz, 'living', 'filled');
      rerenderAddWizard();
    }

    function wizardNext(step) {
      const wiz = uiState.addWizard;
      if (!wiz) return;
      harvestAddWizard();
      if (step === 'name' && !stepIsFilled('name', wiz.values)) {
        focusFirstField(document.querySelector('#form-add-wizard [data-wizard-step="name"]'));
        return;
      }
      completeStep(wiz, step, stepIsFilled(step, wiz.values) ? 'filled' : 'skipped');
      rerenderAddWizard();
    }

    function wizardSkip(step) {
      const wiz = uiState.addWizard;
      if (!wiz) return;
      harvestAddWizard();
      completeStep(wiz, step, 'skipped');
      rerenderAddWizard();
    }

    function wizardReopen(step) {
      const wiz = uiState.addWizard;
      if (!wiz) return;
      harvestAddWizard();
      reopenStep(wiz, step);
      rerenderAddWizard();
    }

    function onAddWizardInput(e) {
      const wiz = uiState.addWizard;
      const form = document.getElementById('form-add-wizard');
      const t = e.target;
      if (!wiz || !form || !t || !form.contains(t)) return;
      const name = t.name || '';
      // The live spelling below writes .value without an event, so any input
      // event on a Marathi box is the user, Suggest, or a Google pick.
      if (name === 'givenMr' || name === 'surnameMr') wiz.touched[name] = true;
      if (name === 'surname') wiz.touched.surname = true;
      harvestAddWizard();
      // Live Marathi spelling while the Marathi box has not been edited by hand.
      if (name === 'given' || name === 'surname') {
        const mrName = name + 'Mr';
        const mrInput = form.querySelector(`[name="${mrName}"]`);
        if (mrInput && !wiz.touched[mrName]) {
          const latin = String(t.value || '').trim();
          let mr = '';
          if (name === 'surname' && latin && latin === String(wiz.presetSurname || '').trim() && wiz.presetSurnameMr) mr = wiz.presetSurnameMr;
          else if (latin) mr = transliterateToMr(latin, { sex: wiz.values.sex || '', field: name });
          mrInput.value = mr;
          wiz.values[mrName] = mr;
        }
      }
      refreshNameExtras(form, name);
      paintAddWizardControls();
    }

    async function cancelAddWizard() {
      if (addWizardIsDirtyNow()) {
        const discard = await confirmDiscardUnsaved();
        if (!discard) return;
      }
      uiState.addWizard = null;
      renderAll();
    }

    function saveAddWizard() {
      const wiz = uiState.addWizard;
      if (!wiz || !canEditTree()) return null;
      harvestAddWizard();
      if (!canSaveWizard(wiz)) {
        if (wiz.status.name || wiz.active !== 'name') {
          if (!wiz.status.sex) completeStep(wiz, 'sex', stepIsFilled('sex', wiz.values) ? 'filled' : 'skipped');
          wiz.active = 'name';
          wiz.focusStep = 'name';
          rerenderAddWizard();
        }
        showToast(wt('saveNeedsName', getUiLanguage()));
        return null;
      }
      const values = JSON.parse(JSON.stringify(wiz.values));
      const mrTouched = { ...(wiz.touched || {}) };
      uiState.addWizard = null;
      const createdId = addNewRelativeToPerson(wiz.anchorId, wiz.relType, values, { mrTouched });
      if (createdId && appState.persons[createdId]) {
        showToast(wt('added', getUiLanguage(), { name: getDisplayName(appState.persons[createdId]) }));
      }
      return createdId;
    }

    function applyWizardLatinValues(p, v) {
      if (!p || !v) return;
      if (v.sex === 'M' || v.sex === 'F' || v.sex === 'U') p.sex = v.sex;
      const given = String(v.given || '').trim();
      if (given) p.given = given;
      if (v.surname != null) p.surname = String(v.surname).trim();
      p.livingStatus = v.livingStatus ? normalizeLivingStatus(v.livingStatus) : 'unknown';
      // Optional "Nickname, title & suffix": stored in the existing person.prefix /
      // suffix / nickname fields (left out when empty, as before).
      [['prefix', 40], ['suffix', 40], ['nickname', 200]].forEach(([k, max]) => {
        const val = String(v[k] || '').trim().slice(0, max);
        if (val) p[k] = val; else delete p[k];
      });
    }

    function applyWizardDetailValues(p, v, mrTouched) {
      if (!p || !v) return;
      const touched = mrTouched || {};
      [['given', 'givenMr'], ['surname', 'surnameMr']].forEach(([latin, mr]) => {
        if (!touched[mr]) return;
        const typed = String(v[mr] || '').trim();
        if (!typed) return;
        if (v.mrManual && v.mrManual[mr]) {
          p[mr] = typed;
          setMrAutoFlag(p, mr, false);
        } else {
          commitMrField(p, latin, mr, typed);
        }
      });
      compactMrAuto(p);
      const birthDate = String(v.birthDate || '').trim();
      const birthPlace = String(v.birthPlace || '').trim();
      if (birthDate || birthPlace) {
        const birt = qeEnsureEvent(p, 'BIRT');
        birt.date = birthDate;
        birt.place = birthPlace;
        qeClearEmptyEvent(p, 'BIRT');
      }
      if (p.livingStatus === 'deceased') {
        const deathDate = String(v.deathDate || '').trim();
        const deathPlace = String(v.deathPlace || '').trim();
        const deathCause = String(v.deathCause || '').trim();
        if (deathDate || deathPlace || deathCause) {
          const deat = qeEnsureEvent(p, 'DEAT');
          deat.date = deathDate;
          deat.place = deathPlace;
          if (deathCause) deat.cause = deathCause;
          qeClearEmptyEvent(p, 'DEAT');
        }
      }
      const photo = String(v.photoUrl || '').trim();
      if (photo && safeImageUrl(photo)) p.photoUrl = photo;
      const bio = String(v.bio || '').trim();
      if (bio) p.bio = bio;
    }

    function initEditSectionsAndWizard() {
      const body = document.getElementById('inspector-body');
      if (!body || body.dataset.wzReady) return;
      body.dataset.wzReady = '1';
      body.addEventListener('click', (e) => {
        const t = e.target;
        if (!t || !t.closest) return;
        const disclose = t.closest('[data-osr-disclose]');
        if (disclose) { e.preventDefault(); toggleNameDisclosure(disclose); return; }
        const menuToggle = t.closest('[data-mr-menu-toggle]');
        if (menuToggle) {
          e.preventDefault();
          const menu = menuToggle.parentElement && menuToggle.parentElement.querySelector('[data-mr-menu]');
          if (!menu) return;
          const opening = menu.classList.contains('hidden');
          closeMrMenus(menu);
          menu.classList.toggle('hidden', !opening);
          menuToggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
          if (opening) { const first = menu.querySelector('[role="menuitem"]'); if (first) { try { first.focus(); } catch (err) {} } }
          return;
        }
        // A menu item runs its own (document-level) handler; just close the menu.
        if (t.closest('[data-mr-menu] [role="menuitem"]')) closeMrMenus(null);
        const toggle = t.closest('[data-edit-section-toggle]');
        if (toggle) { e.preventDefault(); toggleEditSection(toggle.getAttribute('data-edit-section-toggle')); return; }
        if (t.closest('[data-edit-cancel]')) { e.preventDefault(); cancelEditSections(); return; }
        const sexBtn = t.closest('[data-wz-sex]');
        if (sexBtn) { e.preventDefault(); wizardSetSex(sexBtn.getAttribute('data-wz-sex')); return; }
        const livingBtn = t.closest('[data-wz-living]');
        if (livingBtn) { e.preventDefault(); wizardSetLiving(livingBtn.getAttribute('data-wz-living')); return; }
        const next = t.closest('[data-wz-next]');
        if (next) { e.preventDefault(); if (!next.disabled) wizardNext(next.getAttribute('data-wz-next')); return; }
        const skip = t.closest('[data-wz-skip]');
        if (skip) { e.preventDefault(); wizardSkip(skip.getAttribute('data-wz-skip')); return; }
        const chip = t.closest('[data-wizard-chip]');
        if (chip) { e.preventDefault(); wizardReopen(chip.getAttribute('data-wizard-chip')); return; }
        if (t.closest('[data-wz-cancel]')) { e.preventDefault(); cancelAddWizard(); return; }
        const save = t.closest('[data-wz-save]');
        if (save) { e.preventDefault(); if (!save.disabled) saveAddWizard(); return; }
      });
      body.addEventListener('input', onAddWizardInput);
      body.addEventListener('change', onAddWizardInput);
      const onEditNameInput = (e) => {
        const form = document.getElementById('form-edit-person-profile');
        const t = e.target;
        if (!form || !t || !form.contains(t) || !t.name) return;
        if (['given', 'surname', 'nickname', 'altName', 'givenMr', 'surnameMr', 'nicknameMr', 'altNameMr', 'qePrefix', 'qeSuffix', 'sex'].includes(t.name)) {
          refreshNameExtras(form, t.name);
        }
      };
      body.addEventListener('input', onEditNameInput);
      body.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const menu = e.target && e.target.closest && e.target.closest('.osr-mr-menu-wrap');
        const open = menu && menu.querySelector('[data-mr-menu]:not(.hidden)');
        if (!open) return;
        e.preventDefault();
        e.stopPropagation();
        closeMrMenus(null);
        const tg = menu.querySelector('[data-mr-menu-toggle]');
        if (tg) { try { tg.focus(); } catch (err) {} }
      }, true);
      document.addEventListener('click', (e) => {
        const t = e.target;
        if (t && t.closest && (t.closest('[data-mr-menu]') || t.closest('[data-mr-menu-toggle]'))) return;
        closeMrMenus(null);
      });
      body.addEventListener('toggle', (e) => {
        const wiz = uiState.addWizard;
        const d = e.target;
        if (wiz && d && d.matches && d.matches('details[data-wz-mr]')) wiz.mrOpen = d.open;
      }, true);
      body.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
        const t = e.target;
        const form = document.getElementById('form-add-wizard');
        if (!form || !t || !form.contains(t) || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'SUMMARY') return;
        if (t.tagName !== 'INPUT') return;
        e.preventDefault();
        const wiz = uiState.addWizard;
        if (wiz && wiz.active) wizardNext(wiz.active);
        else if (wiz && canSaveWizard(wiz)) saveAddWizard();
      });
      body.addEventListener('submit', (e) => {
        if (e.target && e.target.id === 'form-add-wizard') e.preventDefault();
      });
    }


    function renderInspector(generations) {
      const person = appState.selectedPersonId ? appState.persons[appState.selectedPersonId] : null;
      if (!person) {
        const inspectorCorner = document.getElementById('inspector-deceased-corner');
        if (inspectorCorner) {
          inspectorCorner.classList.add('hidden');
          inspectorCorner.removeAttribute('title');
          inspectorCorner.removeAttribute('aria-label');
        }
        return;
      }

      // Evidence & Citations UI is hidden; assertions on the person record are kept.
      if (uiState.inspectorTab === 'evidence') uiState.inspectorTab = 'profile';

      updateCircleActionActiveState();
      document.getElementById('insp-suggest-actions')?.classList.toggle('hidden', !canSuggestChanges());
      ['btn-insp-circle-edit', 'btn-insp-circle-add', 'btn-avatar-camera'].forEach(id => {
        document.getElementById(id)?.classList.toggle('guest-hidden', guestSession.active);
      });

      const avatarWrap = document.getElementById('inspector-avatar-wrap');
      const avatarImg = document.getElementById('inspector-avatar-img');
      const avatarSvg = document.getElementById('inspector-avatar-svg');

      avatarWrap.className = person.sex === 'F'
        ? 'w-16 h-16 rounded-full border-2 border-rose-300 bg-rose-50/70 flex items-center justify-center overflow-hidden'
        : person.sex === 'M'
          ? 'w-16 h-16 rounded-full border-2 border-sky-300 bg-sky-50/70 flex items-center justify-center overflow-hidden'
          : 'w-16 h-16 rounded-full border-2 border-slate-300 bg-slate-100 flex items-center justify-center overflow-hidden';

      const safePortrait = person.photoUrl ? safeImageUrl(person.photoUrl) : '';
      if (safePortrait) {
        avatarImg.src = safePortrait;
        avatarImg.classList.remove('hidden');
        avatarSvg.classList.add('hidden');
      } else {
        avatarImg.removeAttribute('src');
        avatarImg.classList.add('hidden');
        avatarSvg.classList.remove('hidden');
        avatarSvg.innerHTML = getSilhouetteSvgInner(person.sex);
      }

      document.getElementById('inspector-person-name').textContent = nameWithPrefix(person, getDisplayNameWithMaiden(person), getUiLanguage());
      paintInspectorNickname(person);

      const inspectorCorner = document.getElementById('inspector-deceased-corner');
      if (inspectorCorner) {
        const deceasedLabel = getDeceasedLabel(person);
        if (deceasedLabel) {
          inspectorCorner.classList.remove('hidden');
          inspectorCorner.setAttribute('title', deceasedLabel);
          inspectorCorner.setAttribute('aria-label', deceasedLabel);
        } else {
          inspectorCorner.classList.add('hidden');
          inspectorCorner.removeAttribute('title');
          inspectorCorner.removeAttribute('aria-label');
        }
      }

      const kinshipLabelEl = document.getElementById('inspector-kinship-label');
      const centralId = appState.centralPersonId;
      if (guestSession.active) {
        // A link visitor is nobody in the tree: no "you" / "your ..." labels.
        const genNum = (generations[person.id] ?? 0) + 1;
        kinshipLabelEl.textContent = `Generation ${toRomanNumeral(genNum)}`;
      } else if (centralId && centralId === person.id) {
        kinshipLabelEl.textContent = getUiLanguage() === 'mr' ? formatMarathiSelfLabel(person.sex) : 'This is you';
      } else if (centralId && appState.persons[centralId]) {
        const kin = computeKinship(centralId, person.id);
        kinshipLabelEl.textContent = formatKinshipInspectorLabel(kin, centralId, person.id);
      } else {
        const genNum = (generations[person.id] ?? 0) + 1;
        kinshipLabelEl.textContent = `Generation ${toRomanNumeral(genNum)}`;
      }

      document.getElementById('inspector-vital-text').textContent = getHeaderVitalLine(person);

      const body = document.getElementById('inspector-body');
      const editable = canEditTree();

      // -------------------------------------------------------------------
      // VIEW 1: PROFILE EXTENSION SHEET (Accordion Sheet)
      // -------------------------------------------------------------------
      if (uiState.inspectorTab === 'profile') {
        const mediaItems = person.media || [];
        const emails = person.emails || [];
        const permissions = appState.accessControl?.permissions || [];

        const parents = [];
        const spouses = [];
        const children = [];
        const spouseUnions = [];

        Object.values(appState.families).forEach(f => {
          const selfChild = (f.children || []).find(c => c.personId === person.id);
          if (selfChild) {
            const linkage = normalizeLinkage(selfChild.linkage);
            const role = parentRoleLabel(linkage);
            if (f.partner1Id && appState.persons[f.partner1Id]) {
              parents.push({ person: appState.persons[f.partner1Id], role, kind: 'parent', famId: f.id, linkage });
            }
            if (f.partner2Id && appState.persons[f.partner2Id]) {
              parents.push({ person: appState.persons[f.partner2Id], role, kind: 'parent', famId: f.id, linkage });
            }
          }
          if (f.partner1Id === person.id || f.partner2Id === person.id) {
            const spId = f.partner1Id === person.id ? f.partner2Id : f.partner1Id;
            const spPerson = spId && appState.persons[spId] ? appState.persons[spId] : null;
            const unionStatus = normalizeUnionStatus(f.status);
            if (spPerson) {
              spouses.push({
                person: spPerson,
                role: unionSpouseHeading(unionStatus),
                kind: 'spouse',
                famId: f.id,
                status: unionStatus
              });
            }
            spouseUnions.push({ fam: f, spouse: spPerson });
            (f.children || []).forEach(c => {
              if (appState.persons[c.personId]) {
                const linkage = normalizeLinkage(c.linkage);
                children.push({
                  person: appState.persons[c.personId],
                  role: childRoleLabel(linkage),
                  kind: 'child',
                  famId: f.id,
                  linkage
                });
              }
            });
          }
        });

        const birthEvent = (person.events || []).find(e => e.type === 'BIRT');
        const birthDateStr = birthEvent ? birthEvent.date : '';
        const EVENT_LABELS = {
          BIRT: 'Birth',
          DEAT: 'Death',
          ADOP: 'Adoption',
          RESI: 'Residence',
          OCCU: 'Occupation',
          EDUC: 'Education',
          BURI: 'Burial',
          EVEN: 'Life Event'
        };

        const timelineEntries = [];
        (person.events || []).forEach(ev => {
          const parsed = parseFlexibleDateParts(ev.date);
          const yearStr = parsed?.year ? String(parsed.year) : '—';
          const ageVal = (ev.type !== 'BIRT' && birthDateStr && ev.date) ? computeAgeYears(birthDateStr, ev.date) : null;
          timelineEntries.push({
            kind: 'event',
            id: ev.id,
            sortYear: parsed?.year || 9999,
            yearLabel: yearStr,
            ageLabel: ageVal !== null ? `Age ${ageVal}` : '',
            title: EVENT_LABELS[ev.type] || ev.type || 'Event',
            dateRaw: ev.date || '',
            dateFormatted: ev.date ? formatDisplayDate(ev.date, 'long') : 'Date unrecorded',
            place: ev.place || '',
            spouse: null,
          });
        });

        spouseUnions.forEach(({ fam, spouse }) => {
          const parsed = parseFlexibleDateParts(fam.marriageDate);
          const yearStr = parsed?.year ? String(parsed.year) : '—';
          const ageVal = (birthDateStr && fam.marriageDate) ? computeAgeYears(birthDateStr, fam.marriageDate) : null;
          timelineEntries.push({
            kind: 'marriage',
            id: fam.id,
            sortYear: parsed?.year || 9998,
            yearLabel: yearStr,
            ageLabel: ageVal !== null ? `Age ${ageVal}` : '',
            title: unionFactTitle(fam.status),
            dateRaw: fam.marriageDate || '',
            dateFormatted: fam.marriageDate ? formatDisplayDate(fam.marriageDate, 'short') : '',
            place: fam.marriagePlace || '',
            unionStatus: normalizeUnionStatus(fam.status),
            divorceDateRaw: fam.divorceDate || '',
            divorceDateFormatted: fam.divorceDate ? formatDisplayDate(fam.divorceDate, 'short') : '',
            divorcePlace: fam.divorcePlace || '',
            spouse,
          });
        });

        spouses.sort((a, b) => comparePersonUnions(appState.families[a.famId], appState.families[b.famId]));
        spouses.forEach((item, index) => {
          item.unionIndex = index;
          item.unionTotal = spouses.length;
          item.orderLabel = spouses.length > 1 ? ordinalUnionLabel(index, item.status) : '';
          if (item.orderLabel && item.role === 'Spouse') item.role = item.orderLabel;
          if (item.orderLabel && item.role === 'Former spouse') item.role = 'Former spouse · ' + item.orderLabel;
        });
        spouseUnions.sort((a, b) => comparePersonUnions(a.fam, b.fam));
        timelineEntries.sort((a, b) => {
          const famA = appState.families[a.id];
          const famB = appState.families[b.id];
          if (a.kind === 'marriage' && b.kind === 'marriage' && famA && famB) return comparePersonUnions(famA, famB);
          return a.sortYear - b.sortYear;
        });
        const immediateCount = parents.length + spouses.length + children.length;

        body.innerHTML = `
          <div class="divide-y divide-stone-200">

            <!-- 1. PHOTOS & VIDEOS ACCORDION ROW -->
            <div class="${guestSession.active ? 'guest-hidden' : ''}">
              <div class="px-4 py-3.5 flex items-center justify-between">
                <button type="button" data-toggle-accordion="photos" class="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-600 hover:text-slate-900">
                  <span>PHOTOS &amp; VIDEOS${mediaItems.length > 0 ? ` (${mediaItems.length})` : ''}</span>
                  <span class="text-xs">${uiState.accordions.photos ? '⌃' : '⌄'}</span>
                </button>
                ${editable ? `<button type="button" id="btn-accordion-add-photo" class="text-xs font-semibold text-orange-700 hover:text-orange-900">+ Add</button>` : ''}
              </div>

              ${(uiState.accordions.photos || uiState.showPhotoAddForm) ? `
                <div class="px-4 pb-4 space-y-2.5">
                  ${uiState.showPhotoAddForm && editable ? `
                    <form id="form-add-person-photo" class="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                      <div class="flex flex-wrap gap-1.5">
                        <button type="button" class="js-photo-camera px-3 py-2 min-h-[44px] rounded-lg bg-white border border-stone-300 text-xs font-semibold text-slate-800" data-i18n="takePhoto">Take photo</button>
                        <button type="button" class="js-photo-gallery px-3 py-2 min-h-[44px] rounded-lg bg-white border border-stone-300 text-xs font-semibold text-slate-800" data-i18n="chooseGallery">Choose from gallery</button>
                      </div>
                      <p class="text-[11px] text-slate-500 leading-relaxed">The photo is resized on this device, then stored in Firebase Storage (you must enable Storage in the Firebase console once). You can still paste an https:// link below.</p>
                      <input type="url" name="photoUrl" placeholder="https://example.com/portrait.jpg" title="https:// links only" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                      <input type="text" name="caption" placeholder="Caption (e.g., Wedding Portrait 2007)" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                      <label class="flex items-center gap-1.5 text-[11px] text-slate-700">
                        <input type="checkbox" name="setAsAvatar" checked />
                        <span>Set as primary profile portrait</span>
                      </label>
                      <div class="flex justify-end gap-1.5">
                        <button type="button" id="btn-cancel-photo-form" class="px-2.5 py-1 text-xs text-slate-600">Cancel</button>
                        <button type="submit" class="px-3 py-1 rounded-lg bg-archival-indigo text-white text-xs font-semibold">Save Photo</button>
                      </div>
                    </form>
                  ` : ''}

                  ${(isBlockedImageUrl(person.photoUrl) || mediaItems.some(m => isBlockedImageUrl(m.url))) ? `
                    <p class="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-relaxed" role="status">${escapeHtml(
                      describeBlockedImageUrl(isBlockedImageUrl(person.photoUrl) ? person.photoUrl : (mediaItems.find(m => isBlockedImageUrl(m.url)) || {}).url)
                    )}</p>
                  ` : ''}
                  ${mediaItems.length > 0 ? `
                    <div class="grid grid-cols-3 gap-2">
                      ${mediaItems.map(m => {
                        const src = safeImageUrl(m.url);
                        const blocked = isBlockedImageUrl(m.url);
                        return `
                        <div class="group relative rounded-xl overflow-hidden border ${blocked ? 'border-amber-300' : 'border-stone-200'} aspect-square bg-stone-100">
                          ${src ? `<img src="${escapeAttr(src)}" alt="${escapeAttr(m.caption || '')}" class="w-full h-full object-cover" />` : `<div class="w-full h-full flex items-center justify-center text-[10px] text-amber-900 px-1 text-center">${blocked ? 'https only — not shown' : 'No image'}</div>`}
                          ${editable ? `<button type="button" data-delete-media="${escapeAttr(m.id)}" aria-label="Delete photo" class="touch-visible flex sm:hidden sm:group-hover:flex sm:group-focus-within:flex absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/75 text-white text-[10px] items-center justify-center">✕</button>` : ''}
                        </div>
                      `;
                      }).join('')}
                    </div>
                  ` : (!uiState.showPhotoAddForm ? `<p class="text-xs text-stone-500 italic">No photos or videos linked yet.</p>` : '')}
                </div>
              ` : ''}
            </div>

            <!-- 2. BIOGRAPHY ACCORDION ROW -->
            <div class="${guestSession.active ? 'guest-hidden' : ''}">
              <div class="px-4 py-3.5 flex items-center justify-between">
                <button type="button" data-toggle-accordion="bio" class="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-600 hover:text-slate-900">
                  <span>BIOGRAPHY</span>
                  <span class="text-xs">${uiState.accordions.bio ? '⌃' : '⌄'}</span>
                </button>
                ${editable ? `<button type="button" id="btn-accordion-add-bio" class="text-xs font-semibold text-orange-700 hover:text-orange-900">+ Add</button>` : ''}
              </div>

              ${uiState.accordions.bio ? `
                <div class="px-4 pb-4 text-xs text-slate-700 leading-relaxed">
                  ${person.bio
                    ? `<p class="whitespace-pre-line bg-stone-50 p-3 rounded-xl border border-stone-200">${escapeHtml(person.bio)}</p>`
                    : `<p class="text-stone-500 italic">No biography written yet. Click + Add to record their life story.</p>`
                  }
                </div>
              ` : ''}
            </div>

            <!-- 3. IMMEDIATE FAMILY ACCORDION ROW -->
            <div>
              <div class="px-4 py-3.5 flex items-center justify-between">
                <button type="button" data-toggle-accordion="family" class="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-600 hover:text-slate-900">
                  <span>IMMEDIATE FAMILY${immediateCount > 0 ? ` (${immediateCount})` : ''}</span>
                  <span class="text-xs">${uiState.accordions.family ? '⌃' : '⌄'}</span>
                </button>
                ${editable ? `<button type="button" id="btn-accordion-add-family" class="text-xs font-semibold text-orange-700 hover:text-orange-900">+ Add</button>` : ''}
              </div>

              ${uiState.accordions.family ? `
                <div class="px-4 pb-4 space-y-1.5">
                  ${[...parents, ...spouses, ...children].map(item => `
                    <div class="relative flex items-center gap-2 p-2 rounded-xl border border-stone-200/80 bg-white">
                      ${deceasedCornerHtml(item.person)}
                      <button type="button" data-search-pick="${escapeAttr(item.person.id)}" class="flex-1 min-w-0 flex items-center justify-between gap-2.5 text-left hover:bg-stone-50 rounded-lg px-0.5 py-0.5 transition">
                        <div class="flex items-center gap-2.5 min-w-0">
                          <span class="w-8 h-8 rounded-full border ${item.person.sex === 'F' ? 'border-rose-200 bg-rose-50/70' : 'border-sky-200 bg-sky-50/70'} flex items-center justify-center text-slate-400 shrink-0 overflow-hidden">
                            ${safeImageUrl(item.person.photoUrl)
                              ? `<img src="${escapeAttr(safeImageUrl(item.person.photoUrl))}" alt="" class="w-full h-full object-cover" />`
                              : `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">${getSilhouetteSvgInner(item.person.sex)}</svg>`
                            }
                          </span>
                          <div class="min-w-0">
                            <div class="text-xs font-semibold text-slate-900 truncate">${escapeHtml(getDisplayNameWithMaiden(item.person))}</div>
                            <div class="text-[11px] text-slate-500">${escapeHtml(item.role)}${getCardLifespanLabel(item.person) ? ' · ' + escapeHtml(getCardLifespanLabel(item.person)) : ''}</div>
                          </div>
                        </div>
                        <span class="text-slate-400 text-xs">›</span>
                      </button>
                    </div>
                  `).join('') || `<p class="text-xs text-stone-500 italic">No parents, spouses, or children linked yet.</p>`}
                </div>
              ` : ''}
            </div>

            <!-- 4. FACTS CHRONOLOGICAL TIMELINE ACCORDION ROW (EXPANDED BY DEFAULT) -->
            <div>
              <div class="px-4 py-3.5 flex items-center justify-between">
                <button type="button" data-toggle-accordion="facts" class="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-600 hover:text-slate-900">
                  <span>FACTS</span>
                  <span class="text-xs">${uiState.accordions.facts ? '⌃' : '⌄'}</span>
                </button>
                ${editable ? `<button type="button" id="btn-accordion-add-fact" class="text-xs font-semibold text-orange-700 hover:text-orange-900">+ Add</button>` : ''}
              </div>

              ${uiState.accordions.facts ? `
                <div class="px-4 pb-5 space-y-4">
                  ${uiState.showFactAddForm && editable ? `
                    <form id="form-add-event" class="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                      <div class="text-[11px] font-bold uppercase tracking-wider text-slate-600">Add Life Fact</div>
                      <div class="grid grid-cols-2 gap-2">
                        <select name="evType" class="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
                          <option value="BIRT">Birth</option>
                          <option value="DEAT">Death</option>
                          <option value="RESI">Residence</option>
                          <option value="OCCU">Occupation</option>
                          <option value="EDUC">Education</option>
                          <option value="ADOP">Adoption</option>
                        </select>
                        <input name="evDate" type="text" placeholder="July 4 1977" class="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                      </div>
                      <input name="evPlace" type="text" placeholder="Place (e.g., Springfield)" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                      <div class="flex justify-end gap-1.5">
                        <button type="button" id="btn-cancel-fact-form" class="px-2.5 py-1 text-xs text-slate-600">Cancel</button>
                        <button type="submit" class="px-3 py-1 rounded-lg bg-archival-indigo text-white text-xs font-semibold">Save Fact</button>
                      </div>
                    </form>
                  ` : ''}

                  ${timelineEntries.length === 0 ? `
                    <p class="text-xs text-stone-500 italic">No birth, marriage, or life facts recorded yet. Click <strong>+ Add</strong> above.</p>
                  ` : `
                    <div class="space-y-4 pt-1">
                      ${timelineEntries.map(item => {
                        const isEditingThis = uiState.editingFactItem && uiState.editingFactItem.kind === item.kind && uiState.editingFactItem.id === item.id;
                        return `
                          <div class="space-y-2">
                            <div class="flex items-start gap-4 group">
                              <!-- Left Year & Age Column -->
                              <div class="w-14 shrink-0 text-left">
                                <div class="text-sm font-semibold text-slate-900 leading-tight">${escapeHtml(item.yearLabel)}</div>
                                ${item.ageLabel ? `<div class="text-[11px] text-stone-500 mt-0.5">${escapeHtml(item.ageLabel)}</div>` : ''}
                              </div>

                              <!-- Center Fact Details -->
                              <div class="flex-1 min-w-0 space-y-1">
                                <div class="text-xs font-bold text-slate-900">${escapeHtml(item.title)}</div>

                                ${item.spouse ? `
                                  <button type="button" data-search-pick="${escapeAttr(item.spouse.id)}" class="flex items-center gap-2 py-0.5 text-left group/sp">
                                    <span class="w-7 h-7 rounded-full border ${item.spouse.sex === 'F' ? 'border-rose-200 bg-rose-50/70' : 'border-sky-200 bg-sky-50/70'} flex items-center justify-center text-slate-400 shrink-0 overflow-hidden">
                                      ${safeImageUrl(item.spouse.photoUrl)
                                        ? `<img src="${escapeAttr(safeImageUrl(item.spouse.photoUrl))}" alt="" class="w-full h-full object-cover" />`
                                        : `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">${getSilhouetteSvgInner(item.spouse.sex)}</svg>`
                                      }
                                    </span>
                                    <span class="text-xs font-semibold text-slate-900 group-hover/sp:text-archival-indigo group-hover/sp:underline leading-snug">
                                      ${escapeHtml(getDisplayNameWithMaiden(item.spouse))}
                                    </span>
                                  </button>
                                ` : ''}

                                ${item.dateFormatted ? `<div class="text-xs text-slate-600">${escapeHtml(item.dateFormatted)}</div>` : ''}
                                ${item.place ? `<div class="text-xs text-slate-600">${escapeHtml(item.place)}</div>` : ''}
                                ${item.kind === 'marriage' && item.unionStatus && item.unionStatus !== 'married' ? `<div class="text-xs text-slate-600">${escapeHtml(unionStatusLabel(item.unionStatus))}${item.divorceDateFormatted ? ' · ' + escapeHtml(item.divorceDateFormatted) : ''}${item.divorcePlace ? ' · ' + escapeHtml(item.divorcePlace) : ''}</div>` : ''}
                              </div>

                              <!-- Right Circular Edit Pencil Button -->
                              ${editable ? `
                                <button
                                  type="button"
                                  data-edit-fact-kind="${escapeAttr(item.kind)}"
                                  data-edit-fact-id="${escapeAttr(item.id)}"
                                  title="Edit Fact Date or Place"
                                  class="w-9 h-9 rounded-full border border-stone-200 bg-white hover:bg-stone-100 text-slate-600 flex items-center justify-center shrink-0 shadow-2xs transition"
                                >
                                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 112.828 2.828L11.828 15.828a2 2 0 01-1.414.586H8v-2.414a2 2 0 01.586-1.414z" />
                                  </svg>
                                </button>
                              ` : ''}
                            </div>

                            ${isEditingThis && editable ? `
                              <form data-save-fact-kind="${escapeAttr(item.kind)}" data-save-fact-id="${escapeAttr(item.id)}" class="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2 ml-14">
                                <div class="grid grid-cols-2 gap-2">
                                  <input name="factDate" type="text" value="${escapeAttr(item.dateRaw)}" placeholder="Date (e.g. July 4 1977)" class="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                                  <input name="factPlace" type="text" value="${escapeAttr(item.place)}" placeholder="Place (e.g. Springfield)" class="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                                </div>
                                ${item.kind === 'marriage' ? `
                                  <label class="block text-[11px] font-medium text-slate-700">Union status
                                    <select name="unionStatus" class="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
                                      ${unionStatusOptionsHtml(item.unionStatus)}
                                    </select>
                                  </label>
                                  <label class="block text-[11px] font-medium text-slate-700">End date
                                    <input name="divorceDate" type="text" value="${escapeAttr(item.divorceDateRaw || '')}" placeholder="Date (e.g. July 4 1977)" class="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                                  </label>
                                  <label class="block text-[11px] font-medium text-slate-700">End place
                                    <input name="divorcePlace" type="text" value="${escapeAttr(item.divorcePlace || '')}" placeholder="Place" class="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                                  </label>
                                ` : ''}
                                <div class="flex items-center justify-between">
                                  ${item.kind === 'event' ? `<button type="button" data-delete-event="${escapeAttr(item.id)}" class="text-[11px] font-semibold text-rose-700 hover:underline">Delete Fact</button>` : `<span></span>`}
                                  <div class="flex gap-1.5">
                                    <button type="button" id="btn-cancel-inline-fact" class="px-2.5 py-1 text-xs text-slate-600">Cancel</button>
                                    <button type="submit" class="px-3 py-1 rounded-lg bg-archival-indigo text-white text-xs font-semibold">Save</button>
                                  </div>
                                </div>
                              </form>
                            ` : ''}
                          </div>
                        `;
                      }).join('')}
                    </div>
                  `}
                </div>
              ` : ''}
            </div>

            <!-- 5. GOOGLE ACCOUNT & EMAIL ACCESS SECTION -->
            <div class="p-4 bg-stone-50/70 space-y-2.5 ${guestSession.active ? 'guest-hidden' : ''}">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-bold uppercase tracking-wider text-stone-600">Google User Access (${emails.length})</span>
                ${canAccessAdminPanel() ? `<a href="/admin.html" class="text-[11px] font-semibold text-archival-indigo hover:underline">Admin Panel →</a>` : ''}
              </div>

              ${emails.length > 0 ? `
                <div class="space-y-1.5">
                  ${emails.map(em => {
                    const isSuper = isSuperAdminEmail(em);
                    const perm = permissions.find(pm => pm.email.toLowerCase() === em.toLowerCase());
                    const effectiveRole = isSuper ? 'super_admin' : (perm ? perm.role : '');
                    const roleLabel = isSuper ? 'Super Admin' : effectiveRole === 'edit' || effectiveRole === 'admin' ? 'Edit' : effectiveRole === 'view' ? 'View' : 'Email only (no sign-in yet)';
                    const badgeClass = isSuper
                      ? 'bg-amber-100 text-amber-900'
                      : (effectiveRole === 'edit' || effectiveRole === 'admin')
                        ? 'bg-emerald-100 text-emerald-800'
                        : effectiveRole === 'view'
                          ? 'bg-indigo-100 text-archival-indigo'
                          : 'bg-slate-100 text-slate-600';
                    const badgeHtml = isSuper
                      ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${badgeClass}">Super Admin</span>`
                      : canManageAccess()
                        ? `<button type="button" data-toggle-email-role="${escapeAttr(em)}" title="Switch between Edit and View Access" class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase transition ${effectiveRole === 'edit' || effectiveRole === 'admin' ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-indigo-100 text-archival-indigo hover:bg-indigo-200'}">${effectiveRole === 'edit' || effectiveRole === 'admin' ? 'Edit ↻' : (effectiveRole === 'view' ? 'View ↻' : 'Grant View ↻')}</button>`
                        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${badgeClass}">${escapeHtml(roleLabel)}</span>`;
                    return `
                      <div class="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-stone-200 text-xs">
                        <span class="font-medium text-slate-800 truncate">${escapeHtml(em)}</span>
                        <div class="flex items-center gap-1.5 shrink-0">
                          ${badgeHtml}
                          ${(editable && !isSuper) ? `<button type="button" data-remove-person-email="${escapeAttr(em)}" class="text-slate-400 hover:text-rose-600 px-1">✕</button>` : ''}
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : `<div class="text-[11px] text-stone-500 italic">No Google email linked yet.</div>`}

              ${editable ? `
                <form id="form-add-person-email" class="flex items-center gap-1.5 pt-1">
                  <input type="email" name="newEmail" required placeholder="relative@example.com" class="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                  ${canManageAccess() ? `
                    <select name="emailRole" aria-label="Access Level" class="px-2 py-1.5 text-xs bg-white border border-stone-300 rounded-lg font-medium text-slate-700 shrink-0">
                      <option value="view" selected>View</option>
                      <option value="edit">Edit</option>
                    </select>
                  ` : ''}
                  <button type="submit" class="px-2.5 py-1.5 rounded-lg bg-archival-indigo hover:bg-archival-indigoHover text-white text-xs font-semibold transition shrink-0">+ Add</button>
                </form>
                <p class="text-[11px] text-slate-500 leading-relaxed">${canManageAccess() ? 'New emails are granted View access unless you choose Edit. Only you, the Super Admin, can change who may sign in.' : 'This stores the email on the person. Only the Super Admin can grant sign-in access (View or Edit).'}</p>
              ` : ''}
            </div>

          </div>
        `;
        return;
      }

      function mrGoogleSuggestHtml(mrField, fromName) {
        return `<div class="mt-1" data-mr-google-wrap data-mr-google="${mrField}" data-mr-from="${fromName}">
                  <button type="button" class="p-0 bg-transparent border-0 shadow-none font-normal" data-mr-google-btn>Google सुचवा / Correct with Google</button>
                  <div class="mt-1 text-[11px] text-slate-600 hidden" data-mr-google-status role="status"></div>
                  <div class="mt-1 flex flex-wrap gap-1" data-mr-google-chips></div>
                </div>`;
      }

      // -------------------------------------------------------------------
      // VIEW 2: EDIT IDENTITY, PORTRAIT & BIOGRAPHY
      // -------------------------------------------------------------------
      if (uiState.inspectorTab === 'edit') {
        const existingForm = document.getElementById('form-edit-person-profile');
        if (inspectorEditIsDirty() && inspectorDirtyPersonId === person.id && existingForm) {
          applyEditLockUi();
          return;
        }
        if (pendingInspectorCarry) {
          // Values typed in Quick Edit land in Identity and Status: show them open.
          const open = editSectionOpenMap();
          open.identity = true;
          open.status = true;
        }
        body.innerHTML = inspectorEditFormHtml(person, editable);
        fillInspectorVitalAndFamily(person);
        captureInspectorEditSnapshot(person.id);
        captureEditSectionDefaults();
        if (pendingInspectorCarry) {
          applyIdentityToInspectorForm(pendingInspectorCarry);
          pendingInspectorCarry = null;
        }
        applyI18n(body);
        applyEditLockUi();
        if (pendingEditSectionFocus) {
          const key = pendingEditSectionFocus;
          pendingEditSectionFocus = null;
          const head = body.querySelector(`[data-edit-section-toggle="${key}"]`);
          if (head) { try { head.focus({ preventScroll: false }); } catch (e) {} }
        }
        return;
      }

      if (uiState.inspectorTab === 'add') {
        const wiz = uiState.addWizard;
        if (wiz && wiz.anchorId !== person.id) uiState.addWizard = null;
        if (uiState.addWizard && editable) {
          renderAddWizardInto(body, person);
          return;
        }
        const otherPeople = Object.values(appState.persons).filter(op => op.id !== person.id);
        const allFamiliesArr = Object.values(appState.families);

        body.innerHTML = `
          <div class="p-4 space-y-4">
            ${editable ? `
              <div class="bg-stone-50 p-3.5 rounded-2xl border border-stone-200 space-y-2">
                <div class="text-[11px] font-bold uppercase tracking-wider text-slate-600">Create New Relative</div>
                <div class="grid grid-cols-2 gap-2">
                  <button type="button" data-quick-rel="parent" class="py-2 px-2.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-xs font-semibold text-slate-800 transition">+ New Parent</button>
                  <button type="button" data-quick-rel="spouse" class="py-2 px-2.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-xs font-semibold text-slate-800 transition">+ New Spouse</button>
                  <button type="button" data-quick-rel="child" class="py-2 px-2.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-xs font-semibold text-slate-800 transition">+ New Child</button>
                  <button type="button" data-quick-rel="sibling" class="py-2 px-2.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-xs font-semibold text-slate-800 transition">+ New Sibling</button>
                </div>
              </div>

              ${otherPeople.length > 0 ? `
                <form id="form-provision-link" class="bg-indigo-50/50 p-3.5 rounded-2xl border border-indigo-200 space-y-2.5">
                  <div class="text-[11px] font-bold uppercase tracking-wider text-archival-indigo">Provision Marriage or Adoption Link</div>
                  <p class="text-[11px] text-slate-600">Connect existing individuals across branches for marriage or adoption without duplicating records.</p>

                  <div>
                    <label class="block text-[11px] font-medium text-slate-700 mb-1">Link Action</label>
                    <select id="prov-link-type" name="linkType" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
                      <option value="marriage">Marriage / Partnership with Existing Person</option>
                      <option value="adopt_child">Adopt Existing Person as Child</option>
                      <option value="step_child">Add Existing Person as Stepchild</option>
                      <option value="foster_child">Add Existing Person as Foster Child</option>
                      <option value="guardian_child">Add Existing Person as Ward (guardian)</option>
                      ${allFamiliesArr.length > 0 ? `<option value="adoptive_parents">Assign Adoptive Parents to This Person</option>` : ''}
                      ${allFamiliesArr.length > 0 ? `<option value="step_parents">Assign Step-Parents to This Person</option>` : ''}
                      ${allFamiliesArr.length > 0 ? `<option value="foster_parents">Assign Foster Parents to This Person</option>` : ''}
                      ${allFamiliesArr.length > 0 ? `<option value="guardian_parents">Assign Guardians to This Person</option>` : ''}
                    </select>
                  </div>

                  <div id="prov-target-person-wrap">
                    <label class="block text-[11px] font-medium text-slate-700 mb-1">Select Existing Person in Tree</label>
                    <select name="targetPersonId" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
                      ${otherPeople.map(op => `<option value="${escapeAttr(op.id)}">${escapeHtml(getDisplayName(op))}</option>`).join('')}
                    </select>
                  </div>

                  <div id="prov-adoptive-fam-wrap" class="hidden">
                    <label class="block text-[11px] font-medium text-slate-700 mb-1">Select Adoptive Couple / Family Unit</label>
                    <select name="targetFamilyId" class="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg">
                      ${allFamiliesArr.map(f => {
                        const p1 = f.partner1Id && appState.persons[f.partner1Id] ? getDisplayName(appState.persons[f.partner1Id]) : null;
                        const p2 = f.partner2Id && appState.persons[f.partner2Id] ? getDisplayName(appState.persons[f.partner2Id]) : null;
                        const label = [p1, p2].filter(Boolean).join(' & ') || `Family (${f.id})`;
                        return `<option value="${escapeAttr(f.id)}">${escapeHtml(label)}</option>`;
                      }).join('')}
                    </select>
                  </div>

                  <div id="prov-marriage-meta-wrap" class="grid grid-cols-2 gap-2">
                    <input name="marriageDate" placeholder="June 12 1985" class="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                    <input name="marriagePlace" placeholder="Marriage Place (opt)" class="px-2.5 py-1.5 text-xs bg-white border border-stone-300 rounded-lg" />
                  </div>

                  <button type="submit" class="w-full py-2 rounded-xl bg-archival-indigo hover:bg-archival-indigoHover text-white text-xs font-semibold shadow-2xs transition">Provision Link</button>
                </form>
              ` : ''}
            ` : `<div class="text-xs text-slate-500">View Access Only: Switch to an Editor account to add relatives.</div>`}
          </div>
        `;
        return;
      }

    }

    /* =====================================================================
     * 10. RELATIVE CREATION & KINSHIP PATHFINDER
     * ===================================================================== */

    function applySpouseNameDefaults(anchor, person) {
      const husbandToWife = Boolean(anchor && anchor.sex === 'M' && person && person.sex === 'F');
      const anchorSurname = String((anchor && anchor.surname) || '').trim();
      const currentSurname = String((person && person.surname) || '').trim();
      const currentMaiden = String((person && person.altName) || '').trim();
      const out = { surname: currentSurname, altName: currentMaiden };
      if (husbandToWife) {
        if (!currentSurname) {
          out.surname = anchorSurname;
        } else if (anchorSurname && currentSurname !== anchorSurname) {
          if (!currentMaiden) out.altName = currentSurname;
          out.surname = anchorSurname;
        }
      } else if (!currentSurname) {
        out.surname = anchorSurname;
      }
      const scratch = {
        sex: person && person.sex,
        surname: person && person.surname,
        altName: person && person.altName,
        surnameMr: person && person.surnameMr,
        altNameMr: person && person.altNameMr,
        mrAuto: { ...((person && person.mrAuto) || {}) }
      };
      applyMrSurnameRules(scratch, out, { sourcePerson: anchor });
      out.surnameMr = scratch.surnameMr || '';
      out.altNameMr = scratch.altNameMr || '';
      if (scratch.mrAuto) out.mrAuto = scratch.mrAuto;
      return out;
    }

    function defaultSurnameForNewChild(anchor, state, currentSurname) {
      const existing = String(currentSurname || '').trim();
      if (existing) return existing;
      const anchorId = anchor && anchor.id;
      const families = (state && state.families) || {};
      const persons = (state && state.persons) || {};
      const fam = Object.values(families).find((f) => f && (f.partner1Id === anchorId || f.partner2Id === anchorId));
      const p1 = fam && fam.partner1Id ? persons[fam.partner1Id] : null;
      const p2 = fam && fam.partner2Id ? persons[fam.partner2Id] : null;
      const father = (p1 && p1.sex === 'M') ? p1 : (p2 && p2.sex === 'M') ? p2 : null;
      if (father) {
        const fromFather = String(father.surname || '').trim();
        if (fromFather) return fromFather;
      }
      return String((anchor && anchor.surname) || '').trim();
    }

    // values (from the add-person wizard) fill the new person in the same undo
    // step; without them the old placeholder person ("Father", "Child", ...) is made.
    function addNewRelativeToPerson(anchorId, relType, values = null, opts = {}) {
      const anchor = appState.persons[anchorId];
      if (!anchor) return;
      // In focus view, open the anchor's branch so the new relative is visible.
      if (uiState.focusMode) setFocusPerson(anchorId, { render: false });
      const anchorName = getDisplayName(anchor);
      let createdId = null;

      commitMutation(`Added ${relType} to ${anchorName}`, (state) => {
        const newId = generateId('p');
        createdId = newId;
        const defaultSurname = anchor.surname || 'Family';

        if (relType === 'parent') {
          let parentFam = Object.values(state.families).find(f => (f.children || []).some(c => c.personId === anchorId));
          const isSecondParent = Boolean(parentFam && parentFam.partner1Id && !parentFam.partner2Id);
          state.persons[newId] = {
            id: newId,
            given: isSecondParent ? 'Mother' : 'Father',
            surname: defaultSurname,
            altName: '',
            sex: isSecondParent ? 'F' : 'M',
            livingStatus: 'deceased',
            emails: [],
            photoUrl: '',
            media: [],
            bio: '',
            events: [],
            assertions: [],
            customTags: []
          };
          if (parentFam && (!parentFam.partner1Id || !parentFam.partner2Id)) {
            if (!parentFam.partner1Id) parentFam.partner1Id = newId;
            else parentFam.partner2Id = newId;
          } else {
            const famId = generateId('f');
            state.families[famId] = {
              id: famId,
              partner1Id: newId,
              partner2Id: null,
              marriageDate: '',
              marriagePlace: '',
              status: 'married',
              children: [{ personId: anchorId, linkage: 'biological' }]
            };
          }
        } else if (relType === 'spouse') {
          const spouseSex = anchor.sex === 'M' ? 'F' : anchor.sex === 'F' ? 'M' : 'U';
          const spouseNames = applySpouseNameDefaults(anchor, { sex: spouseSex, surname: '', altName: '' });
          state.persons[newId] = {
            id: newId,
            given: 'Partner',
            surname: spouseNames.surname,
            altName: spouseNames.altName,
            surnameMr: spouseNames.surnameMr || '',
            altNameMr: spouseNames.altNameMr || '',
            mrAuto: spouseNames.mrAuto || undefined,
            sex: spouseSex,
            livingStatus: anchor.livingStatus || 'living',
            emails: [],
            photoUrl: '',
            media: [],
            bio: '',
            events: [],
            assertions: [],
            customTags: []
          };
          const openFam = Object.values(state.families).find(f =>
            (f.partner1Id === anchorId && !f.partner2Id) ||
            (f.partner2Id === anchorId && !f.partner1Id)
          );
          if (openFam) {
            if (!openFam.partner1Id) openFam.partner1Id = newId;
            else openFam.partner2Id = newId;
          } else {
            const famId = generateId('f');
            state.families[famId] = {
              id: famId,
              partner1Id: anchorId,
              partner2Id: newId,
              marriageDate: '',
              marriagePlace: '',
              status: 'married',
              children: []
            };
          }
        } else if (relType === 'child') {
          state.persons[newId] = {
            id: newId,
            given: 'Child',
            surname: defaultSurnameForNewChild(anchor, state, ''),
            altName: '',
            sex: 'U',
            livingStatus: 'living',
            emails: [],
            photoUrl: '',
            media: [],
            bio: '',
            events: [],
            assertions: [],
            customTags: []
          };
          let fam = Object.values(state.families).find(f => f.partner1Id === anchorId || f.partner2Id === anchorId);
          if (!fam) {
            const famId = generateId('f');
            fam = { id: famId, partner1Id: anchorId, partner2Id: null, marriageDate: '', marriagePlace: '', status: 'married', children: [] };
            state.families[famId] = fam;
          }
          fam.children.push({ personId: newId, linkage: 'biological' });
        } else if (relType === 'sibling') {
          state.persons[newId] = {
            id: newId,
            given: 'Sibling',
            surname: defaultSurname,
            altName: '',
            sex: 'U',
            livingStatus: anchor.livingStatus || 'living',
            emails: [],
            photoUrl: '',
            media: [],
            bio: '',
            events: [],
            assertions: [],
            customTags: []
          };
          let parentFam = Object.values(state.families).find(f => (f.children || []).some(c => c.personId === anchorId));
          if (!parentFam) {
            const parentId = generateId('p');
            state.persons[parentId] = {
              id: parentId,
              given: 'Parent',
              surname: defaultSurname,
              altName: '',
              sex: 'U',
              livingStatus: 'deceased',
              emails: [],
              photoUrl: '',
              media: [],
              bio: '',
              events: [],
              assertions: [],
              customTags: []
            };
            const famId = generateId('f');
            parentFam = {
              id: famId,
              partner1Id: parentId,
              partner2Id: null,
              marriageDate: '',
              marriagePlace: '',
              status: 'married',
              children: [{ personId: anchorId, linkage: 'biological' }]
            };
            state.families[famId] = parentFam;
          }
          parentFam.children.push({ personId: newId, linkage: 'biological' });
        }

        const created = state.persons[newId];
        if (created && values) applyWizardLatinValues(created, values);
        if (created) {
          const source = relType === 'child'
            ? (function () {
                const fam = Object.values(state.families || {}).find((f) => f && (f.partner1Id === anchorId || f.partner2Id === anchorId));
                const p1 = fam && fam.partner1Id ? state.persons[fam.partner1Id] : null;
                const p2 = fam && fam.partner2Id ? state.persons[fam.partner2Id] : null;
                return (p1 && p1.sex === 'M') ? p1 : (p2 && p2.sex === 'M') ? p2 : anchor;
              }())
            : anchor;
          applyMrSurnameRules(created, { surname: created.surname, altName: created.altName }, { sourcePerson: source });
          applyAutoMarathiNames(created);
          compactMrAuto(created);
          if (values) applyWizardDetailValues(created, values, (opts && opts.mrTouched) || {});
        }
        applyAutoMarathiNamesToPeople(state.persons);
        state.selectedPersonId = newId;
      });

      if (createdId) {
        // After the wizard everything is already filled in: show the read-only sections.
        if (values) uiState.editSections = {};
        openInspector(createdId, 'edit');
      }
      return createdId;
    }

    function normalizeLinkage(linkage) {
      return (linkage === 'adoptive' || linkage === 'step' || linkage === 'foster' || linkage === 'guardian') ? linkage : 'biological';
    }

    function childRoleLabel(linkage) {
      if (linkage === 'adoptive') return 'Adopted child';
      if (linkage === 'step') return 'Stepchild';
      if (linkage === 'foster') return 'Foster child';
      if (linkage === 'guardian') return 'Ward';
      return 'Child';
    }

    function parentRoleLabel(linkage) {
      if (linkage === 'adoptive') return 'Adoptive parent';
      if (linkage === 'step') return 'Step-parent';
      if (linkage === 'foster') return 'Foster parent';
      if (linkage === 'guardian') return 'Guardian';
      return 'Parent';
    }

    function linkageLineStyle(linkage) {
      const kind = normalizeLinkage(linkage);
      if (kind === 'adoptive' || kind === 'step') return { color: '#0284C7', dashed: true };
      if (kind === 'foster') return { color: '#0F766E', dashed: true };
      if (kind === 'guardian') return { color: '#7C3AED', dashed: true };
      return { color: '#94A3B8', dashed: false };
    }

    function parentIdsOfPerson(personId, stateObj) {
      const state = stateObj || appState;
      const ids = [];
      Object.values(state.families || {}).forEach(fam => {
        (fam.children || []).forEach(c => {
          if ((c && (c.personId || c)) !== personId) return;
          if (fam.partner1Id) ids.push(fam.partner1Id);
          if (fam.partner2Id) ids.push(fam.partner2Id);
        });
      });
      return [...new Set(ids)];
    }

    function sharedParentIds(personA, personB, stateObj) {
      const a = new Set(parentIdsOfPerson(personA, stateObj));
      return parentIdsOfPerson(personB, stateObj).filter(id => a.has(id));
    }

    function familyMarriageYear(fam) {
      if (!fam || !fam.marriageDate) return 9999;
      if (typeof parseFlexibleDateParts === 'function') {
        const parsed = parseFlexibleDateParts(fam.marriageDate);
        if (parsed && parsed.year) return Number(parsed.year);
      }
      const m = String(fam.marriageDate).match(/\b((?:1[5-9]|20)\d{2})\b/);
      return m ? Number(m[1]) : 9999;
    }

    function comparePersonUnions(a, b) {
      const ao = Number.isFinite(Number(a.unionOrder)) ? Number(a.unionOrder) : null;
      const bo = Number.isFinite(Number(b.unionOrder)) ? Number(b.unionOrder) : null;
      if (ao != null || bo != null) return (ao == null ? 9999 : ao) - (bo == null ? 9999 : bo) || String(a.id).localeCompare(String(b.id));
      return familyMarriageYear(a) - familyMarriageYear(b) || String(a.id).localeCompare(String(b.id));
    }

    function unionsForPerson(personId, stateObj) {
      const state = stateObj || appState;
      return Object.values(state.families || {})
        .filter(fam => fam && (fam.partner1Id === personId || fam.partner2Id === personId))
        .sort(comparePersonUnions);
    }

    function ordinalUnionLabel(index, status) {
      const n = index + 1;
      const end = n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';
      const union = unionIsFormer(status) ? 'union' : 'marriage';
      return n + end + ' ' + union;
    }

    function applyUnionOrderSwap(stateObj, personId, famId, direction) {
      const list = unionsForPerson(personId, stateObj);
      const idx = list.findIndex(fam => fam.id === famId);
      const next = idx + direction;
      if (idx < 0 || next < 0 || next >= list.length) return false;
      const ordered = list.slice();
      const tmp = ordered[idx];
      ordered[idx] = ordered[next];
      ordered[next] = tmp;
      ordered.forEach((fam, i) => { stateObj.families[fam.id].unionOrder = i + 1; });
      return true;
    }

    function qualifyKinTitle(title, linkages) {
      const kinds = (linkages || []).filter(l => l === 'step' || l === 'adoptive' || l === 'foster' || l === 'guardian');
      if (!kinds.length || !title) return title;
      if (kinds.includes('foster')) {
        const exactFoster = {
          Son: 'Foster son', Daughter: 'Foster daughter', Child: 'Foster child',
          Father: 'Foster father', Mother: 'Foster mother', Parent: 'Foster parent',
          Brother: 'Foster brother', Sister: 'Foster sister', Sibling: 'Foster sibling'
        };
        return exactFoster[title] || ('Foster ' + title);
      }
      if (kinds.includes('guardian')) {
        const exactGuard = {
          Son: 'Ward', Daughter: 'Ward', Child: 'Ward',
          Father: 'Guardian', Mother: 'Guardian', Parent: 'Guardian'
        };
        return exactGuard[title] || title;
      }
      const step = kinds.includes('step');
      const exact = step ? {
        Son: 'Stepson', Daughter: 'Stepdaughter', Child: 'Stepchild',
        Father: 'Stepfather', Mother: 'Stepmother', Parent: 'Step-parent',
        Brother: 'Stepbrother', Sister: 'Stepsister', Sibling: 'Stepsibling'
      } : {
        Son: 'Adopted son', Daughter: 'Adopted daughter', Child: 'Adopted child',
        Father: 'Adoptive father', Mother: 'Adoptive mother', Parent: 'Adoptive parent',
        Brother: 'Adopted brother', Sister: 'Adopted sister', Sibling: 'Adopted sibling'
      };
      if (exact[title]) return exact[title];
      if (title === 'Self' || title === 'Wife' || title === 'Husband' || title === 'Spouse' || /^In-Law/i.test(title)) return title;
      if (step) {
        if (/^(Great-)*Grand/i.test(title)) return 'Step-' + title[0].toLowerCase() + title.slice(1);
        return 'Step ' + title;
      }
      if (/Father|Mother|Parent|Uncle|Aunt/.test(title)) return 'Adoptive ' + title[0].toLowerCase() + title.slice(1);
      return 'Adopted ' + title[0].toLowerCase() + title.slice(1);
    }

    function birthPartsOf(person) {
      const ev = (person && person.events || []).find(e => e && e.type === 'BIRT');
      if (!ev || ev.date == null || ev.date === '') return null;
      return typeof parseFlexibleDateParts === 'function' ? parseFlexibleDateParts(ev.date) : null;
    }

    function kinshipTitleFlags(title) {
      const t = String(title || '');
      return {
        half: /^Half-/i.test(t),
        step: /^Step/i.test(t),
        adoptive: /^(Adoptive |Adopted )/i.test(t)
      };
    }

    function resolveKinshipPattern(res, fromId, toId) {
      if (!res) return '';
      if (res.pattern) return res.pattern;
      if (typeof encodeKinshipPattern === 'function' && Array.isArray(res.path) && res.path.length >= 2) {
        return encodeKinshipPattern(res.path, id => appState.persons[id] && appState.persons[id].sex);
      }
      return '';
    }

    function buildMarathiKinOpts(res, fromId, toId) {
      const fromP = appState.persons[fromId];
      const toP = appState.persons[toId];
      const flags = kinshipTitleFlags(res && res.title);
      const pattern = resolveKinshipPattern(res, fromId, toId);
      let ageRelation = null;
      if (typeof ageRelationFromBirthParts === 'function') {
        ageRelation = ageRelationFromBirthParts(birthPartsOf(fromP), birthPartsOf(toP));
      }
      return {
        path: res && res.path,
        pathIds: res && res.pathIds,
        pattern,
        englishTitle: res && res.title,
        fromName: fromP ? getDisplayName(fromP) : '',
        toName: toP ? getDisplayName(toP) : '',
        fromSex: fromP && fromP.sex,
        toSex: toP && toP.sex,
        ageRelation,
        getSex: (id) => appState.persons[id] && appState.persons[id].sex,
        half: flags.half,
        step: flags.step,
        adoptive: flags.adoptive
      };
    }

    function formatKinshipOfSentence(res, fromId, toId) {
      const fromP = appState.persons[fromId];
      const toP = appState.persons[toId];
      const fromName = fromP ? getDisplayName(fromP) : '';
      const toName = toP ? getDisplayName(toP) : '';
      if (!res) return '';
      if (res.title === 'Self') {
        return getUiLanguage() === 'mr'
          ? formatMarathiSelfLabel((toP && toP.sex) || (fromP && fromP.sex))
          : 'This is you';
      }
      if (getUiLanguage() === 'mr' && typeof formatMarathiKinshipSentence === 'function') {
        return formatMarathiKinshipSentence(buildMarathiKinOpts(res, fromId, toId));
      }
      return `${toName} is ${res.title} of ${fromName}`;
    }

    function formatKinshipYourSentence(res, toId) {
      const fromId = appState.centralPersonId;
      const toP = appState.persons[toId];
      const toName = toP ? getDisplayName(toP) : '';
      if (!res) return '';
      if (res.title === 'Self') {
        return getUiLanguage() === 'mr'
          ? formatMarathiSelfLabel(toP && toP.sex)
          : 'This is you';
      }
      if (getUiLanguage() === 'mr' && typeof formatMarathiKinshipSentence === 'function') {
        return formatMarathiKinshipSentence(buildMarathiKinOpts(res, fromId, toId));
      }
      return `${toName} is your ${res.title}`;
    }

    function formatKinshipInspectorLabel(res, fromId, toId) {
      if (res && res.title === 'Self') {
        const toP = appState.persons[toId];
        const fromP = appState.persons[fromId];
        return getUiLanguage() === 'mr'
          ? formatMarathiSelfLabel((toP && toP.sex) || (fromP && fromP.sex))
          : 'This is you';
      }
      if (getUiLanguage() === 'mr' && typeof formatMarathiKinshipLabel === 'function') {
        if (!res) return EXTENDED_RELATIVE_MR;
        return formatMarathiKinshipLabel(buildMarathiKinOpts(res, fromId, toId));
      }
      return res ? `Your ${res.title.toLowerCase()}` : 'Extended relative';
    }

    function refreshKinshipBanner() {
      const res = uiState.highlightedKinship;
      const banner = document.getElementById('kinship-banner');
      const el = document.getElementById('kinship-banner-text');
      if (!banner || !el || !res) return;
      const fromId = res.pathIds && res.pathIds[0];
      const toId = res.pathIds && res.pathIds[res.pathIds.length - 1];
      if (!fromId || !toId) return;
      el.textContent = uiState.kinshipBannerMode === 'your'
        ? formatKinshipYourSentence(res, toId)
        : formatKinshipOfSentence(res, fromId, toId);
    }

    function computeKinship(fromId, toId) {
      if (!fromId || !toId || !appState.persons[fromId] || !appState.persons[toId]) return null;
      if (fromId === toId) {
        return { title: 'Self', pathIds: [fromId] };
      }

      const adj = {};
      Object.keys(appState.persons).forEach(id => { adj[id] = []; });

      Object.values(appState.families).forEach(f => {
        const p1 = f.partner1Id && appState.persons[f.partner1Id] ? f.partner1Id : null;
        const p2 = f.partner2Id && appState.persons[f.partner2Id] ? f.partner2Id : null;
        if (p1 && p2) {
          adj[p1].push({ to: p2, dir: 'spouse' });
          adj[p2].push({ to: p1, dir: 'spouse' });
        }
        (f.children || []).forEach(c => {
          if (!appState.persons[c.personId]) return;
          const linkage = normalizeLinkage(c.linkage);
          [p1, p2].filter(Boolean).forEach(pid => {
            adj[c.personId].push({ to: pid, dir: 'up', linkage });
            adj[pid].push({ to: c.personId, dir: 'down', linkage });
          });
        });
      });

      const queue = [[{ id: fromId, dir: null, linkage: null }]];
      const visited = new Set([fromId]);
      const linkRank = (l) => (l === 'step' ? 2 : l === 'adoptive' ? 1 : 0);

      while (queue.length > 0) {
        const path = queue.shift();
        const curr = path[path.length - 1];
        if (curr.id === toId) {
          const steps = path.slice(1);
          const dirs = steps.map(s => s.dir);
          const pcLinks = steps.filter(s => s.dir === 'up' || s.dir === 'down').map(s => s.linkage);
          const target = appState.persons[toId];
          const sex = target?.sex || 'U';
          let title = 'Extended Relative';
          let stepSibling = false;

          if (dirs.length === 1 && dirs[0] === 'spouse') {
            title = sex === 'F' ? 'Wife' : sex === 'M' ? 'Husband' : 'Spouse';
          } else if (dirs.every(d => d === 'up')) {
            const n = dirs.length;
            const base = sex === 'F' ? 'Mother' : sex === 'M' ? 'Father' : 'Parent';
            title = n === 1 ? base : n === 2 ? `Grand${base.toLowerCase()}` : `${'Great-'.repeat(n - 2)}Grand${base.toLowerCase()}`;
          } else if (dirs.every(d => d === 'down')) {
            const n = dirs.length;
            const base = sex === 'F' ? 'Daughter' : sex === 'M' ? 'Son' : 'Child';
            title = n === 1 ? base : n === 2 ? `Grand${base.toLowerCase()}` : `${'Great-'.repeat(n - 2)}Grand${base.toLowerCase()}`;
          } else {
            const firstDown = dirs.indexOf('down');
            if (firstDown > 0 && dirs.slice(0, firstDown).every(d => d === 'up') && dirs.slice(firstDown).every(d => d === 'down')) {
              const u = firstDown;
              const d = dirs.length - firstDown;
              if (u === 1 && d === 1) {
                title = sex === 'F' ? 'Sister' : sex === 'M' ? 'Brother' : 'Sibling';
              } else if (u >= 2 && d === 1) {
                const base = sex === 'F' ? 'Aunt' : sex === 'M' ? 'Uncle' : 'Aunt/Uncle';
                title = u === 2 ? base : `${'Great-'.repeat(u - 2)}${base}`;
              } else if (u === 1 && d >= 2) {
                const base = sex === 'F' ? 'Niece' : sex === 'M' ? 'Nephew' : 'Niece/Nephew';
                title = d === 2 ? base : `${'Great-'.repeat(d - 2)}${base}`;
              } else {
                const deg = Math.min(u, d) - 1;
                const rem = Math.abs(u - d);
                const ord = ['1st', '2nd', '3rd', '4th', '5th'][deg - 1] || `${deg}th`;
                title = `${ord} Cousin${rem > 0 ? ` (${rem}x removed)` : ''}`;
              }
            } else if (dirs.length === 3 && dirs[0] === 'up' && dirs[1] === 'spouse' && dirs[2] === 'down') {
              // A parent's spouse's child who is not also the parent's child: step-sibling.
              // (A shared parent is a 2-step path, so it always wins over this one.)
              stepSibling = true;
              title = sex === 'F' ? 'Stepsister' : sex === 'M' ? 'Stepbrother' : 'Stepsibling';
            } else if (dirs.includes('spouse')) {
              title = 'In-Law / Spouse Relative';
            }
          }

          if (!stepSibling) title = qualifyKinTitle(title, pcLinks);
          if ((title === 'Brother' || title === 'Sister' || title === 'Sibling') && sharedParentIds(fromId, toId).length === 1) {
            title = title === 'Brother' ? 'Half-brother' : title === 'Sister' ? 'Half-sister' : 'Half-sibling';
          }
          let pattern = '';
          if (typeof encodeKinshipPattern === 'function') {
            // A step-sibling reads like a sibling in Marathi (सावत्र भाऊ / बहीण), not as the
            // parent's spouse's child, so encode it as the sibling path.
            const patternPath = stepSibling ? [path[0], path[1], { id: path[3].id, dir: 'down' }] : path;
            pattern = encodeKinshipPattern(patternPath, id => appState.persons[id] && appState.persons[id].sex) || '';
          }
          return {
            title,
            pathIds: path.map(s => s.id),
            path,
            pattern
          };
        }

        const edgeRank = (e) => linkRank(e.linkage) * 2 + (e.dir === 'spouse' ? 1 : 0);
        const edges = (adj[curr.id] || []).slice().sort((a, b) => edgeRank(a) - edgeRank(b));
        for (const edge of edges) {
          if (!visited.has(edge.to)) {
            visited.add(edge.to);
            queue.push([...path, { id: edge.to, dir: edge.dir, linkage: edge.linkage || null }]);
          }
        }
      }
      return null;
    }

    /* =====================================================================
     * 11. EVENT LISTENERS & INITIALIZATION
     * ===================================================================== */

    const SEARCH_PAGE_SIZE = 10;
    let searchResultPage = 0;
    let lastSearchResults = [];
    let lastSearchQuery = '';

    function collectSearchFields(person) {
      const fields = [];
      const seen = new Set();
      const add = (field, text) => {
        const value = String(text || '').trim();
        if (!value) return;
        const key = field + '\0' + value.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        fields.push({ field, text: value });
      };
      add('name', getDisplayName(person));
      add('name', formatDisplayName(person, 'en'));
      add('name', formatDisplayName(person, 'mr'));
      collectNameSearchTexts(person).forEach((text) => add('name', text));
      add('altName', person.altName);
      add('altName', person.altNameMr);
      add('nickname', person.nickname);
      add('nickname', person.nicknameMr);
      (person.emails || []).forEach(email => add('email', email));
      add('notes', person.bio || person.notes);
      add('village', person.village);
      (person.events || []).forEach(ev => {
        add('place', ev.place);
        add('village', ev.village);
        add('year', ev.date);
        const parsed = ev.date && typeof parseFlexibleDateParts === 'function' ? parseFlexibleDateParts(ev.date) : null;
        if (parsed && parsed.year) add('year', String(parsed.year));
        add('notes', ev.notes || ev.note);
      });
      Object.values(appState.families || {}).forEach(fam => {
        if (!fam || (fam.partner1Id !== person.id && fam.partner2Id !== person.id)) return;
        add('place', fam.marriagePlace);
        add('village', fam.village);
        add('year', fam.marriageDate);
        const parsed = fam.marriageDate && typeof parseFlexibleDateParts === 'function' ? parseFlexibleDateParts(fam.marriageDate) : null;
        if (parsed && parsed.year) add('year', String(parsed.year));
      });
      return fields;
    }

    function searchPeople(query) {
      const needle = String(query || '').toLowerCase().trim();
      if (!needle) return [];
      const nameHits = [];
      const otherHits = [];
      Object.values(appState.persons || {}).forEach(person => {
        const fields = collectSearchFields(person);
        const hits = fields.filter(f => f.text.toLowerCase().includes(needle));
        if (!hits.length) return;
        const row = { person, hits };
        if (hits.some(h => h.field === 'name' || h.field === 'altName')) nameHits.push(row);
        else otherHits.push(row);
      });
      const byName = (a, b) => getDisplayName(a.person).localeCompare(getDisplayName(b.person), undefined, { sensitivity: 'base' });
      nameHits.sort(byName);
      otherHits.sort(byName);
      return nameHits.concat(otherHits);
    }

    function highlightSearchText(text, query) {
      const src = String(text || '');
      const q = String(query || '');
      if (!q) return escapeHtml(src);
      const lower = src.toLowerCase();
      const needle = q.toLowerCase();
      let out = '';
      let i = 0;
      while (i < src.length) {
        const hit = lower.indexOf(needle, i);
        if (hit < 0) {
          out += escapeHtml(src.slice(i));
          break;
        }
        out += escapeHtml(src.slice(i, hit));
        out += '<mark class="search-hit">' + escapeHtml(src.slice(hit, hit + q.length)) + '</mark>';
        i = hit + needle.length;
        if (!needle.length) break;
      }
      return out;
    }

    const SEARCH_FIELD_LABELS = {
      name: 'Name',
      altName: 'Also known as',
      email: 'Email',
      place: 'Place',
      village: 'Village',
      year: 'Year',
      notes: 'Notes'
    };

    function renderSearchResults(query, page) {
      const searchDropdown = document.getElementById('search-results-dropdown');
      if (!searchDropdown) return { total: 0, page: 0, pages: 0 };
      const q = String(query || '').trim();
      lastSearchQuery = q;
      if (!q || (typeof isAuthorizedViewer === 'function' && !isAuthorizedViewer())) {
        lastSearchResults = [];
        searchResultPage = 0;
        searchDropdown.classList.add('hidden');
        searchDropdown.innerHTML = '';
        return { total: 0, page: 0, pages: 0 };
      }
      lastSearchResults = searchPeople(q);
      const total = lastSearchResults.length;
      const pages = Math.max(1, Math.ceil(total / SEARCH_PAGE_SIZE) || 1);
      searchResultPage = Math.max(0, Math.min(pages - 1, page == null ? searchResultPage : page));
      if (!total) {
        searchDropdown.innerHTML = '<div class="px-3 py-2 text-xs text-slate-400">No matches found</div>';
        searchDropdown.classList.remove('hidden');
        return { total: 0, page: 0, pages: 1 };
      }
      const start = searchResultPage * SEARCH_PAGE_SIZE;
      const rows = lastSearchResults.slice(start, start + SEARCH_PAGE_SIZE);
      const items = rows.map(row => {
        const p = row.person;
        const nameHit = row.hits.find(h => h.field === 'name') || { text: getDisplayName(p) };
        const extra = row.hits.find(h => h.field !== 'name');
        const snippet = extra
          ? `<div class="text-[10.5px] text-slate-500 truncate">${escapeHtml(SEARCH_FIELD_LABELS[extra.field] || extra.field)}: ${highlightSearchText(extra.text, q)}</div>`
          : '';
        return `<button type="button" role="option" data-search-pick="${escapeAttr(p.id)}" class="w-full text-left px-3 py-2 hover:bg-parchment-50 text-xs">
              <span class="flex items-center justify-between gap-2">
                <span class="deceased-corner-host font-semibold text-slate-900 truncate">${highlightSearchText(nameHit.text, q)}${deceasedCornerHtml(p)}</span>
                <span class="text-[10.5px] text-slate-500 shrink-0">${escapeHtml(getCardLifespanLabel(p))}</span>
              </span>
              ${snippet}
            </button>`;
      }).join('');
      const from = start + 1;
      const to = start + rows.length;
      const pager = `<div id="search-results-pager">
            <span class="text-[10.5px] text-slate-600">${from}–${to} of ${total}</span>
            <span class="flex items-center gap-1">
              <button type="button" data-search-page="prev" ${searchResultPage === 0 ? 'disabled' : ''} class="px-2 py-1 rounded-lg border border-parchment-300 text-[10.5px] font-semibold text-slate-700 disabled:opacity-40">Prev</button>
              <button type="button" data-search-page="next" ${searchResultPage >= pages - 1 ? 'disabled' : ''} class="px-2 py-1 rounded-lg border border-parchment-300 text-[10.5px] font-semibold text-slate-700 disabled:opacity-40">Next</button>
            </span>
          </div>`;
      searchDropdown.innerHTML = items + pager;
      searchDropdown.classList.remove('hidden');
      return { total, page: searchResultPage, pages, shown: rows.length };
    }


    function openPrintTreeDialog() {
      const modal = document.getElementById('print-tree-modal');
      if (!modal) return;
      modal.classList.remove('hidden');
      const first = document.getElementById('btn-print-branch');
      if (first) first.focus();
    }

    function closePrintTreeDialog() {
      const modal = document.getElementById('print-tree-modal');
      if (modal) modal.classList.add('hidden');
    }

    function printTreeView(scope) {
      const wanted = scope === 'full' ? 'full' : 'branch';
      closePrintTreeDialog();
      const prev = {
        focusMode: uiState.focusMode,
        viewMode: uiState.viewMode,
        zoom: uiState.zoom,
        panX: uiState.panX,
        panY: uiState.panY
      };
      const caption = document.getElementById('print-tree-caption');
      const treeTitle = (appState.tree && appState.tree.title) || getSiteTitle();
      if (uiState.viewMode !== 'canvas') uiState.viewMode = 'canvas';
      forceFullCanvasDraw = true;
      if (wanted === 'full') {
        uiState.focusMode = false;
        if (caption) caption.textContent = treeTitle + ' — Full tree';
        renderAll();
        fitTreeToScreen();
        renderVisualCanvas(computeTreeLayout(), { skipRecull: true });
      } else {
        const pid = getFocusPersonId() || appState.selectedPersonId || appState.centralPersonId;
        if (pid) setFocusPerson(pid, { enableFocus: true, render: false });
        else uiState.focusMode = true;
        if (caption) caption.textContent = treeTitle + ' — Current branch';
        renderAll();
        fitTreeToScreen();
        renderVisualCanvas(computeTreeLayout(), { skipRecull: true });
      }
      document.body.classList.add('printing');
      document.body.setAttribute('data-print-scope', wanted);
      let restored = false;
      const restore = () => {
        if (restored) return;
        restored = true;
        forceFullCanvasDraw = false;
        window.clearTimeout(restoreTimer);
        window.removeEventListener('afterprint', restore);
        document.body.classList.remove('printing');
        document.body.removeAttribute('data-print-scope');
        uiState.focusMode = prev.focusMode;
        uiState.viewMode = prev.viewMode;
        uiState.zoom = prev.zoom;
        uiState.panX = prev.panX;
        uiState.panY = prev.panY;
        renderAll();
        applyCanvasTransform();
      };
      window.addEventListener('afterprint', restore);
      const restoreTimer = window.setTimeout(restore, 1500);
      try {
        window.print();
      } catch (err) {
        restore();
        throw err;
      }
      return { scope: wanted, restore };
    }

    function focusNeighborPersonCard(current, key) {
      const currentId = current && current.getAttribute && current.getAttribute('data-person-card');
      const layout = lastRenderedLayout || computeTreeLayout();
      const curPos = currentId && layout.nodes ? layout.nodes[currentId] : null;
      if (curPos) {
        const cx = curPos.x + CARD_W / 2;
        const cy = curPos.y + CARD_H / 2;
        let bestId = null;
        let bestScore = Infinity;
        Object.keys(layout.nodes).forEach(id => {
          if (id === currentId) return;
          const pos = layout.nodes[id];
          const dx = (pos.x + CARD_W / 2) - cx;
          const dy = (pos.y + CARD_H / 2) - cy;
          let aligned = false;
          let primary = 0;
          let secondary = 0;
          if (key === 'ArrowRight') { aligned = dx > 8; primary = dx; secondary = Math.abs(dy); }
          else if (key === 'ArrowLeft') { aligned = dx < -8; primary = -dx; secondary = Math.abs(dy); }
          else if (key === 'ArrowDown') { aligned = dy > 8; primary = dy; secondary = Math.abs(dx); }
          else if (key === 'ArrowUp') { aligned = dy < -8; primary = -dy; secondary = Math.abs(dx); }
          if (!aligned) return;
          const score = primary + secondary * 1.6;
          if (score < bestScore) { bestScore = score; bestId = id; }
        });
        if (bestId) {
          const bestPos = layout.nodes[bestId];
          const viewport = document.getElementById('canvas-viewport');
          const vw = (viewport && viewport.clientWidth) || 960;
          const vh = (viewport && viewport.clientHeight) || 640;
          uiState.panX = vw / 2 - (bestPos.x + CARD_W / 2) * uiState.zoom;
          uiState.panY = vh / 2 - (bestPos.y + CARD_H / 2) * uiState.zoom;
          renderVisualCanvas(layout, { skipRecull: true });
          const best = document.querySelector('[data-person-card="' + CSS.escape(bestId) + '"]');
          if (best) {
            best.focus();
            return best;
          }
        }
      }
      const cards = Array.from(document.querySelectorAll('[data-person-card]'));
      if (!cards.length) return null;
      const cur = current.getBoundingClientRect();
      const cx = cur.left + cur.width / 2;
      const cy = cur.top + cur.height / 2;
      let best = null;
      let bestScore = Infinity;
      cards.forEach(el => {
        if (el === current) return;
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const dx = x - cx;
        const dy = y - cy;
        let aligned = false;
        let primary = 0;
        let secondary = 0;
        if (key === 'ArrowRight') { aligned = dx > 8; primary = dx; secondary = Math.abs(dy); }
        else if (key === 'ArrowLeft') { aligned = dx < -8; primary = -dx; secondary = Math.abs(dy); }
        else if (key === 'ArrowDown') { aligned = dy > 8; primary = dy; secondary = Math.abs(dx); }
        else if (key === 'ArrowUp') { aligned = dy < -8; primary = -dy; secondary = Math.abs(dx); }
        if (!aligned) return;
        const score = primary + secondary * 1.6;
        if (score < bestScore) { bestScore = score; best = el; }
      });
      if (!best) return null;
      best.focus();
      if (typeof best.scrollIntoView === 'function') best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return best;
    }

    function initEvents() {
      // Google Authentication Modal & Actions
      function openGoogleAuthModal() {
        const card = document.getElementById('auth-modal-current-card');
        const signoutBtn = document.getElementById('btn-google-signout');
        const oauthLabel = document.getElementById('btn-google-oauth-label');
        const activeEmail = getActiveUserEmail();

        if (activeEmail && firebaseUser) {
          const role = getEffectiveSessionRole();
          const roleName = role === 'super_admin' ? 'Super Admin' : role === 'admin' ? 'Administrator' : role === 'edit' ? 'Edit Access' : role === 'view' ? 'View Access' : 'Restricted';
          card.innerHTML = `
            <div class="font-semibold text-slate-900">Signed in with Google</div>
            <div class="text-slate-700 mt-0.5">${escapeHtml(activeEmail)}</div>
            <div class="text-[11px] text-emerald-700 font-semibold mt-1">Role: ${escapeHtml(roleName)} · Persistent Session Active</div>
          `;
          signoutBtn.classList.remove('hidden');
          oauthLabel.textContent = 'Switch Google Account';
        } else {
          card.innerHTML = `
            <div class="font-semibold text-slate-900">Not Signed In</div>
            <div class="text-slate-600 mt-0.5">Sign in once with your authorized Google Account. No records are loaded until sign-in succeeds.</div>
          `;
          signoutBtn.classList.add('hidden');
          oauthLabel.textContent = 'Continue with Google Account';
        }
        document.getElementById('modal-google-auth').classList.remove('hidden');
      }

      document.getElementById('btn-google-account')?.addEventListener('click', openGoogleAuthModal);
      document.getElementById('btn-banner-signin')?.addEventListener('click', openGoogleAuthModal);
      document.getElementById('btn-unauth-signin')?.addEventListener('click', () => signInWithGooglePopup(false));
      document.getElementById('btn-unauth-redirect')?.addEventListener('click', signInWithGoogleRedirectFlow);
      document.getElementById('btn-trigger-google-oauth')?.addEventListener('click', () => {
        signInWithGooglePopup(Boolean(getActiveUserEmail()));
      });
      document.getElementById('btn-trigger-google-redirect')?.addEventListener('click', signInWithGoogleRedirectFlow);
      document.getElementById('btn-google-signout')?.addEventListener('click', signOutGoogleUser);

      if (authChannel) {
        authChannel.onmessage = () => {
          if (auth && auth.currentUser) {
            auth.currentUser.reload().then(() => renderAll()).catch(() => renderAll());
          } else {
            renderAll();
          }
        };
      }

      // View Switcher
      document.getElementById('btn-view-canvas')?.addEventListener('click', () => {
        uiState.viewMode = 'canvas';
        renderAll();
      });
      document.getElementById('btn-view-list')?.addEventListener('click', () => {
        uiState.viewMode = 'list';
        renderAll();
      });

      // Undo / Redo
      document.getElementById('btn-undo')?.addEventListener('click', undo);
      document.getElementById('btn-redo')?.addEventListener('click', redo);
      document.addEventListener('keydown', e => {
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault();
          undo();
        } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
          e.preventDefault();
          redo();
        }
      });

      // Generation Depth Popover
      const genPopover = document.getElementById('popover-gen-depth');
      const genToggle = document.getElementById('btn-gen-depth-toggle');
      new MutationObserver(() => {
        genToggle.setAttribute('aria-expanded', String(!genPopover.classList.contains('hidden')));
      }).observe(genPopover, { attributes: true, attributeFilter: ['class'] });
      genToggle.addEventListener('click', () => {
        genPopover.classList.toggle('hidden');
      });
      document.getElementById('btn-close-gen-depth')?.addEventListener('click', () => {
        genPopover.classList.add('hidden');
        genToggle.focus();
      });
      document.querySelectorAll('[data-set-gen-depth]').forEach(btn => {
        btn.addEventListener('click', () => {
          uiState.generationDepth = parseInt(btn.dataset.setGenDepth, 10) || 5;
          renderAll();
          fitTreeToScreen();
        });
      });
      document.getElementById('btn-center-on-main')?.addEventListener('click', () => {
        goToCentralPerson();
        document.getElementById('popover-gen-depth').classList.add('hidden');
      });

      // Rename Tree Dialog
      document.getElementById('btn-rename-tree')?.addEventListener('click', () => {
        if (!canEditTree()) return;
        if (!canAccessAdminPanel()) {
          showToast('Only an Admin or the Super Admin can rename the tree.');
          return;
        }
        const dlgInput = document.getElementById('dialog-input');
        dlgInput.value = appState.tree.title || getSiteTitle();
        document.getElementById('modal-dialog').classList.remove('hidden');
        setTimeout(() => { dlgInput.focus(); dlgInput.select(); }, 0);
      });
      document.getElementById('dialog-input')?.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          document.getElementById('dialog-confirm').click();
        }
      });
      document.getElementById('dialog-cancel')?.addEventListener('click', () => {
        document.getElementById('modal-dialog').classList.add('hidden');
      });
      document.getElementById('dialog-confirm')?.addEventListener('click', () => {
        const val = document.getElementById('dialog-input').value.trim();
        if (val && val !== appState.tree.title) {
          commitMutation(`Renamed tree to "${val}"`, s => { s.tree.title = val; });
        }
        document.getElementById('modal-dialog').classList.add('hidden');
      });

      // Empty Tree Add First Person
      document.getElementById('btn-empty-add-first')?.addEventListener('click', () => {
        if (!canEditTree()) return;
        const newId = generateId('p');
        const activeEmail = getActiveUserEmail();
        commitMutation('Added founding person to ' + getSiteTitle(), s => {
          s.persons[newId] = {
            id: newId,
            given: sessionAuth.displayName ? sessionAuth.displayName.split(' ')[0] : 'Founding',
            surname: sessionAuth.displayName && sessionAuth.displayName.includes(' ') ? sessionAuth.displayName.split(' ').slice(1).join(' ') : 'Ancestor',
            altName: '',
            sex: 'U',
            livingStatus: 'living',
            emails: activeEmail ? [activeEmail] : [],
            photoUrl: sessionAuth.photoURL || '',
            media: [],
            bio: '',
            events: [],
            assertions: [],
            customTags: []
          };
          s.centralPersonId = newId;
          s.selectedPersonId = newId;
        });
        openInspector(newId, 'edit');
        fitTreeToScreen();
      });

      // Inspector Drawer Controls
      document.getElementById('btn-toggle-inspector')?.addEventListener('click', () => {
        if (uiState.inspectorOpen) requestCloseInspector();
        else openInspector(appState.selectedPersonId || appState.centralPersonId, 'profile');
      });
      document.getElementById('btn-close-inspector')?.addEventListener('click', () => { requestCloseInspector(); });
      document.getElementById('btn-insp-circle-profile')?.addEventListener('click', async () => {
        if (!(await requestLeaveInspectorEdit())) return;
        uiState.inspectorTab = 'profile';
        renderAll();
      });
      document.getElementById('btn-insp-circle-edit')?.addEventListener('click', () => {
        const id = appState.selectedPersonId || appState.centralPersonId;
        if (id) openQuickEditModal(id);
      });
      document.getElementById('btn-insp-suggest')?.addEventListener('click', () => {
        const id = appState.selectedPersonId || appState.centralPersonId;
        if (id) openSuggestChange(id);
      });
      document.getElementById('btn-insp-suggest-relative')?.addEventListener('click', () => {
        const id = appState.selectedPersonId || appState.centralPersonId;
        if (id) openSuggestNewRelative(id);
      });
      document.getElementById('btn-insp-suggest-delete')?.addEventListener('click', () => {
        const id = appState.selectedPersonId || appState.centralPersonId;
        if (id) openSuggestDelete(id);
      });
      document.getElementById('btn-suggest-close')?.addEventListener('click', closeSuggestChange);
      document.getElementById('btn-suggest-cancel')?.addEventListener('click', closeSuggestChange);
      document.getElementById('suggest-field')?.addEventListener('change', paintSuggestCurrent);
      document.getElementById('suggest-form')?.addEventListener('submit', (e) => { e.preventDefault(); submitSuggestChange(); });
      document.getElementById('btn-suggest-signin')?.addEventListener('click', async () => {
        const pid = suggestPersonId;
        const ok = await upgradeGuestToGoogle();
        if (ok && pid && appState.persons[pid] && canSuggestChanges()) openSuggestChange(pid);
        else if (ok) closeSuggestChange();
      });
      document.getElementById('btn-suggest-rel-close')?.addEventListener('click', closeSuggestNewRelative);
      document.getElementById('btn-suggest-rel-cancel')?.addEventListener('click', closeSuggestNewRelative);
      document.getElementById('suggest-rel-form')?.addEventListener('submit', (e) => { e.preventDefault(); submitSuggestNewRelative(); });
      document.getElementById('suggest-rel-relation')?.addEventListener('change', () => { relSurnameTouched = false; paintRelativePrefill(); });
      document.getElementById('suggest-rel-sex')?.addEventListener('change', paintRelativePrefill);
      document.getElementById('suggest-rel-living')?.addEventListener('change', paintRelativePrefill);
      document.getElementById('suggest-rel-surname')?.addEventListener('input', () => { relSurnameTouched = true; });
      document.getElementById('btn-suggest-rel-signin')?.addEventListener('click', async () => {
        const pid = suggestPersonId;
        const ok = await upgradeGuestToGoogle();
        if (ok && pid && appState.persons[pid] && canSuggestChanges()) openSuggestNewRelative(pid);
        else if (ok) closeSuggestNewRelative();
      });
      document.getElementById('btn-suggest-del-close')?.addEventListener('click', closeSuggestDelete);
      document.getElementById('btn-suggest-del-cancel')?.addEventListener('click', closeSuggestDelete);
      document.getElementById('suggest-del-form')?.addEventListener('submit', (e) => { e.preventDefault(); submitSuggestDelete(); });
      document.getElementById('btn-suggest-del-signin')?.addEventListener('click', async () => {
        const pid = suggestPersonId;
        const ok = await upgradeGuestToGoogle();
        if (ok && pid && appState.persons[pid] && canSuggestChanges()) openSuggestDelete(pid);
        else if (ok) closeSuggestDelete();
      });
      document.getElementById('btn-insp-circle-add')?.addEventListener('click', async () => {
        if (!(await requestLeaveInspectorEdit())) return;
        uiState.inspectorTab = 'add';
        renderAll();
      });
      document.getElementById('btn-avatar-camera')?.addEventListener('click', async () => {
        if (!(await requestLeaveInspectorEdit())) return;
        uiState.inspectorTab = 'profile';
        uiState.accordions.photos = true;
        uiState.showPhotoAddForm = true;
        renderAll();
        if (typeof canEditTree === 'function' && canEditTree()) {
          document.getElementById('input-photo-camera')?.click();
        }
      });
      document.getElementById('btn-insp-circle-more')?.addEventListener('click', e => {
        e.stopPropagation();
        document.getElementById('insp-more-menu').classList.toggle('hidden');
      });
      document.getElementById('btn-set-as-central')?.addEventListener('click', () => {
        const pid = appState.selectedPersonId;
        if (pid && appState.persons[pid]) {
          appState.centralPersonId = pid;
          document.getElementById('insp-more-menu').classList.add('hidden');
          renderAll();
          centerOnPerson(pid, true);
          showToast(`Centered tree on ${getDisplayName(appState.persons[pid])}`);
        }
      });
      document.getElementById('btn-trace-to-central')?.addEventListener('click', () => {
        document.getElementById('insp-more-menu').classList.add('hidden');
        const fromId = appState.centralPersonId;
        const toId = appState.selectedPersonId;
        const res = computeKinship(fromId, toId);
        if (res) {
          uiState.highlightedKinship = res;
          uiState.kinshipBannerMode = 'your';
          document.getElementById('kinship-banner-text').textContent = formatKinshipYourSentence(res, toId);
          document.getElementById('kinship-banner').classList.remove('hidden');
          renderAll();
        } else {
          showToast('No direct lineage path found between these two individuals.');
        }
      });
      document.getElementById('btn-delete-person')?.addEventListener('click', () => {
        document.getElementById('insp-more-menu').classList.add('hidden');
        const pid = appState.selectedPersonId;
        const person = appState.persons[pid];
        if (!person) return;
        const pName = getDisplayName(person);
        if (!window.confirm(`Remove ${pName} from the tree? Their family links will be detached. You can undo this right after with Ctrl+Z.`)) return;
        commitMutation(`Removed ${pName}`, s => {
          delete s.persons[pid];
          Object.keys(s.families).forEach(fid => {
            const f = s.families[fid];
            if (f.partner1Id === pid) f.partner1Id = null;
            if (f.partner2Id === pid) f.partner2Id = null;
            f.children = (f.children || []).filter(c => c.personId !== pid);
            if (!f.partner1Id && !f.partner2Id && f.children.length === 0) {
              delete s.families[fid];
            }
          });
          s.selectedPersonId = Object.keys(s.persons)[0] || null;
          if (s.centralPersonId === pid) s.centralPersonId = s.selectedPersonId;
        });
        closeInspector();
      });

      // Kinship Modal. From / To are searchable pickers (src/person-picker.js), the same
      // component and matching (filterPeopleForShare) as the share-link person picker:
      // type English or Marathi, arrow keys / Enter / Esc, click or tap. The hidden inputs
      // #kinship-from-select / #kinship-to-select still hold the chosen person ids.
      function kinshipPickerRows(query) {
        const lang = getUiLanguage();
        const otherLang = lang === 'mr' ? 'en' : 'mr';
        return filterPeopleForShare(appState.persons, query).map(r => {
          const p = r.person;
          const label = getDisplayName(p);
          const other = formatDisplayName(p, otherLang);
          const year = birthYearOfPerson(p);
          const sub = [other && other !== label && !/^Unnamed/.test(other) ? other : '', year].filter(Boolean).join(' · ');
          return { id: p.id, label, sub };
        });
      }
      function makeKinshipPicker(kind) {
        const hidden = document.getElementById(`kinship-${kind}-select`);
        const input = document.getElementById(`kinship-${kind}-search`);
        const list = document.getElementById(`kinship-${kind}-list`);
        if (!hidden || !input || !list) return null;
        return createPersonPicker({
          input,
          list,
          wrap: document.getElementById(`kinship-${kind}-wrap`),
          itemAttr: 'data-kinship-person-id',
          showAllOnFocus: true,
          getRows: kinshipPickerRows,
          getSelectedId: () => hidden.value,
          getSelectedLabel: () => { const p = appState.persons[hidden.value]; return p ? getDisplayName(p) : ''; },
          onSelect: (id) => { hidden.value = id; hidden.dispatchEvent(new Event('change', { bubbles: true })); },
          emptyText: () => (getUiLanguage() === 'mr' ? 'कोणतीही व्यक्ती सापडली नाही' : 'No matching people')
        });
      }
      const kinshipFromPicker = makeKinshipPicker('from');
      const kinshipToPicker = makeKinshipPicker('to');
      function paintKinshipPickers() {
        if (kinshipFromPicker) kinshipFromPicker.paint();
        if (kinshipToPicker) kinshipToPicker.paint();
      }

      document.getElementById('btn-open-kinship')?.addEventListener('click', () => {
        const persons = Object.values(appState.persons);
        if (persons.length < 2) {
          showToast('Add at least two people to compute kinship.');
          return;
        }
        const fromSel = document.getElementById('kinship-from-select');
        const toSel = document.getElementById('kinship-to-select');
        fromSel.value = (appState.centralPersonId && appState.persons[appState.centralPersonId]) ? appState.centralPersonId : persons[0].id;
        if (appState.selectedPersonId && appState.persons[appState.selectedPersonId] && appState.selectedPersonId !== fromSel.value) {
          toSel.value = appState.selectedPersonId;
        } else {
          toSel.value = (persons.find(p => p.id !== fromSel.value) || persons[1]).id;
        }
        if (kinshipFromPicker) kinshipFromPicker.reset();
        if (kinshipToPicker) kinshipToPicker.reset();
        updateKinshipModalPreview();
        document.getElementById('modal-kinship').classList.remove('hidden');
        // Ready to type: put the cursor in To Person (text selected, list not opened until you type or press a key).
        if (kinshipToPicker) kinshipToPicker.focusQuietly();
      });

      function updateKinshipModalPreview() {
        const fromId = document.getElementById('kinship-from-select').value;
        const toId = document.getElementById('kinship-to-select').value;
        const box = document.getElementById('kinship-result-box');
        const res = computeKinship(fromId, toId);
        if (!res) {
          box.innerHTML = `<span class="text-slate-500">No connected family path found between these two individuals.</span>`;
          return;
        }
        const trail = res.pathIds.map(id => escapeHtml(getDisplayName(appState.persons[id]))).join(' → ');
        box.innerHTML = `
          <div class="font-bold text-archival-indigo">${escapeHtml(formatKinshipOfSentence(res, fromId, toId))}</div>
          <div class="text-[11px] text-slate-600 mt-1">${trail}</div>
        `;
      }

      const onKinshipSelectionChange = () => { paintKinshipPickers(); updateKinshipModalPreview(); };
      document.getElementById('kinship-from-select')?.addEventListener('change', onKinshipSelectionChange);
      document.getElementById('kinship-to-select')?.addEventListener('change', onKinshipSelectionChange);
      document.getElementById('btn-highlight-kinship')?.addEventListener('click', () => {
        const fromId = document.getElementById('kinship-from-select').value;
        const toId = document.getElementById('kinship-to-select').value;
        const res = computeKinship(fromId, toId);
        if (res) {
          uiState.highlightedKinship = res;
          uiState.kinshipBannerMode = 'of';
          document.getElementById('kinship-banner-text').textContent = formatKinshipOfSentence(res, fromId, toId);
          document.getElementById('kinship-banner').classList.remove('hidden');
          document.getElementById('modal-kinship').classList.add('hidden');
          renderAll();
        }
      });
      document.getElementById('btn-clear-kinship')?.addEventListener('click', () => {
        uiState.highlightedKinship = null;
        document.getElementById('kinship-banner').classList.add('hidden');
        renderAll();
      });

      // Quick Search
      const searchInput = document.getElementById('search-input');
      const searchDropdown = document.getElementById('search-results-dropdown');
      const searchWrapEl = document.getElementById('header-search-wrap');
      const searchToggleBtn = document.getElementById('btn-search-toggle');
      const setMobileSearchOpen = (openIt, returnFocus) => {
        searchWrapEl.classList.toggle('search-open', openIt);
        searchToggleBtn.setAttribute('aria-expanded', String(openIt));
        if (openIt) setTimeout(() => document.getElementById('search-input').focus(), 0);
        else if (returnFocus) searchToggleBtn.focus();
      };
      searchToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setMobileSearchOpen(!searchWrapEl.classList.contains('search-open'), false);
      });
      document.getElementById('search-input')?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && searchWrapEl.classList.contains('search-open')) {
          e.preventDefault();
          e.stopPropagation();
          searchDropdown.classList.add('hidden');
          setMobileSearchOpen(false, true);
        }
      });
      document.addEventListener('click', (e) => {
        if (searchWrapEl.classList.contains('search-open') && !searchWrapEl.contains(e.target) && e.target !== searchToggleBtn) {
          setMobileSearchOpen(false, false);
        }
      });
      searchInput.addEventListener('input', () => {
        searchResultPage = 0;
        renderSearchResults(searchInput.value, 0);
      });

      // Canvas Pan, Zoom & Generation Jump
      const viewport = document.getElementById('canvas-viewport');
      viewport.addEventListener('pointerover', (e) => {
        if (!isMouseLikePointer(e)) return;
        const card = e.target.closest && e.target.closest('.person-card');
        if (card) openAddBarOnCard(card);
      });
      viewport.addEventListener('pointerout', (e) => {
        if (!isMouseLikePointer(e)) return;
        const card = e.target.closest && e.target.closest('.person-card');
        if (!card) return;
        const next = e.relatedTarget;
        if (next && (card === next || card.contains(next))) return;
        scheduleHideAddBar();
      });
      // Pointer events cover mouse, pen and touch. One pointer pans; two pointers pinch-zoom.
      const activePointers = new Map();
      let pinchStart = null;
      let dragMoved = false;
      let suppressNextClick = false;
      const pressedCards = new Map();
      // Once a pan or pinch is under way, capture the pointer on the viewport (which is
      // never re-rendered) so moves keep arriving even if the touched card is culled.
      // Not done on pointerdown, so a plain tap still clicks the card.
      const captureOnViewport = (pointerId) => {
        try { if (!viewport.hasPointerCapture(pointerId)) viewport.setPointerCapture(pointerId); } catch (_) { /* pointer already gone */ }
      };
      const zoomAt = (mx, my, nextZoomRaw) => {
        const nextZoom = Math.max(0.28, Math.min(2.1, nextZoomRaw));
        uiState.panX = mx - (mx - uiState.panX) * (nextZoom / uiState.zoom);
        uiState.panY = my - (my - uiState.panY) * (nextZoom / uiState.zoom);
        uiState.zoom = nextZoom;
        applyCanvasTransform();
      };
      const zoomAroundCentre = (factor) => {
        const rect = viewport.getBoundingClientRect();
        zoomAt(rect.width / 2, rect.height / 2, uiState.zoom * factor);
      };
      viewport.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const onInteractive = e.target.closest('[data-person-card]') || e.target.closest('button');
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pressedCard = e.pointerType !== 'mouse' && e.target.closest('[data-person-card]');
        if (pressedCard) { pressedCards.set(e.pointerId, pressedCard); canvasPinnedNodes.add(pressedCard); }
        if (activePointers.size === 2) {
          const [a, b] = Array.from(activePointers.values());
          const rect = viewport.getBoundingClientRect();
          pinchStart = {
            dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
            zoom: uiState.zoom,
            cx: (a.x + b.x) / 2 - rect.left,
            cy: (a.y + b.y) / 2 - rect.top
          };
          uiState.isDragging = false;
          dragMoved = true;
          activePointers.forEach((_, id) => captureOnViewport(id));
          return;
        }
        // Mouse drags never start on a card/button (keeps click behaviour); touch may pan from anywhere.
        if (onInteractive && e.pointerType === 'mouse') return;
        uiState.isDragging = true;
        dragMoved = false;
        uiState.dragOriginX = e.clientX;
        uiState.dragOriginY = e.clientY;
        uiState.dragStartX = e.clientX - uiState.panX;
        uiState.dragStartY = e.clientY - uiState.panY;
        viewport.classList.add('cursor-grabbing');
      });
      window.addEventListener('pointermove', e => {
        if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinchStart && activePointers.size >= 2) {
          const [a, b] = Array.from(activePointers.values());
          const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
          zoomAt(pinchStart.cx, pinchStart.cy, pinchStart.zoom * (dist / pinchStart.dist));
          pinchStart.zoom = uiState.zoom;
          pinchStart.dist = dist;
          return;
        }
        if (!uiState.isDragging) return;
        if (!dragMoved && Math.hypot(e.clientX - uiState.dragOriginX, e.clientY - uiState.dragOriginY) < 6) return;
        if (!dragMoved) captureOnViewport(e.pointerId);
        dragMoved = true;
        uiState.panX = e.clientX - uiState.dragStartX;
        uiState.panY = e.clientY - uiState.dragStartY;
        applyCanvasTransform();
      });
      const endPointer = (e) => {
        activePointers.delete(e.pointerId);
        const pressedCard = pressedCards.get(e.pointerId);
        if (pressedCard) { pressedCards.delete(e.pointerId); canvasPinnedNodes.delete(pressedCard); }
        if (activePointers.size < 2) pinchStart = null;
        if (activePointers.size === 0) {
          if (pressedCard && dragMoved) scheduleVisibleCanvasRefresh();
          if (uiState.isDragging && dragMoved) suppressNextClick = true;
          uiState.isDragging = false;
          viewport.classList.remove('cursor-grabbing');
          setTimeout(() => { suppressNextClick = false; }, 0);
        }
      };
      window.addEventListener('pointerup', endPointer);
      window.addEventListener('pointercancel', endPointer);
      // Safari backstop: stop the page itself from scrolling or pinch-zooming while a
      // finger moves on the tree (touch-action alone is not always honoured on iOS).
      // touchmove only, so taps still produce clicks.
      viewport.addEventListener('touchmove', e => {
        if (e.cancelable && !e.target.closest('.canvas-float-toolbar')) e.preventDefault();
      }, { passive: false });
      ['gesturestart', 'gesturechange'].forEach(type => viewport.addEventListener(type, e => e.preventDefault(), { passive: false }));
      // A pan that ended over a card should not also open that card.
      viewport.addEventListener('click', e => {
        if (suppressNextClick) {
          e.stopPropagation();
          e.preventDefault();
          suppressNextClick = false;
        }
      }, true);
      viewport.addEventListener('keydown', e => {
        const card = e.target.closest && e.target.closest('[data-person-card]');
        if (card && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          card.click();
          return;
        }
        if (card && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          focusNeighborPersonCard(card, e.key);
          return;
        }
        if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(e.target?.tagName) && e.key !== '+' && e.key !== '-') return;
        const step = 60;
        if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAroundCentre(1.15); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomAroundCentre(0.87); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); uiState.panX += step; applyCanvasTransform(); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); uiState.panX -= step; applyCanvasTransform(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); uiState.panY += step; applyCanvasTransform(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); uiState.panY -= step; applyCanvasTransform(); }
      });
      viewport.addEventListener('wheel', e => {
        if (!isAuthorizedViewer()) return;
        e.preventDefault();
        const rect = viewport.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        if (e.ctrlKey && Math.abs(e.deltaY) < 50) {
          // Trackpad pinch gesture: smooth, proportional zoom
          zoomAt(mx, my, uiState.zoom * Math.exp(-e.deltaY * 0.01));
          return;
        }
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        const nextZoom = Math.max(0.28, Math.min(2.1, uiState.zoom * factor));
        uiState.panX = mx - (mx - uiState.panX) * (nextZoom / uiState.zoom);
        uiState.panY = my - (my - uiState.panY) * (nextZoom / uiState.zoom);
        uiState.zoom = nextZoom;
        applyCanvasTransform();
      }, { passive: false });

      document.getElementById('btn-zoom-in')?.addEventListener('click', () => zoomAroundCentre(1.15));
      document.getElementById('btn-zoom-out')?.addEventListener('click', () => zoomAroundCentre(0.87));
      document.getElementById('btn-zoom-reset')?.addEventListener('click', () => {
        const rect = viewport.getBoundingClientRect();
        zoomAt(rect.width / 2, rect.height / 2, 1);
      });
      document.getElementById('btn-fit-screen')?.addEventListener('click', fitTreeToScreen);
      document.getElementById('btn-go-to-me')?.addEventListener('click', goToCentralPerson);
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'h' && e.key !== 'H') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (isTypingOrEditableTarget(e.target) || isTypingOrEditableTarget(document.activeElement)) return;
        if (isModalOrDialogOpen()) return;
        e.preventDefault();
        goToCentralPerson();
      });
      document.getElementById('btn-toggle-full-tree')?.addEventListener('click', () => setFullTreeMode(uiState.focusMode));
      const openPrint = () => openPrintTreeDialog();
      document.getElementById('btn-print-tree')?.addEventListener('click', openPrint);
      document.getElementById('btn-print-tree-menu')?.addEventListener('click', openPrint);
      document.getElementById('btn-merge-duplicates-menu')?.addEventListener('click', () => openMergeDuplicatesDialog());
      document.getElementById('btn-tidy-links-menu')?.addEventListener('click', () => runFamilyLinkTidy());
      bindMergeDuplicatesUi();
      document.getElementById('btn-print-branch')?.addEventListener('click', () => printTreeView('branch'));
      document.getElementById('btn-print-full')?.addEventListener('click', () => printTreeView('full'));
      document.getElementById('print-tree-modal')?.addEventListener('click', (e) => {
        if (e.target && e.target.closest('[data-print-cancel]')) closePrintTreeDialog();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !document.getElementById('print-tree-modal')?.classList.contains('hidden')) {
          closePrintTreeDialog();
        }
      });


      // Delegated Clicks across Canvas, Outline & Profile Sheet
      document.addEventListener('click', e => {
        if (!e.target.closest('#btn-insp-circle-more') && !e.target.closest('#insp-more-menu')) {
          document.getElementById('insp-more-menu')?.classList.add('hidden');
        }

        const closeModalBtn = e.target.closest('[data-close-modal]');
        if (closeModalBtn) {
          document.getElementById(closeModalBtn.dataset.closeModal)?.classList.add('hidden');
          return;
        }

        const jumpGenBtn = e.target.closest('[data-jump-gen]');
        if (jumpGenBtn) {
          const g = parseInt(jumpGenBtn.dataset.jumpGen, 10);
          const vh = viewport.clientHeight || 560;
          const stage = document.getElementById('canvas-stage');
          uiState.panY = vh / 2 - (TOP_OFFSET + g * LAYER_HEIGHT + CARD_H / 2) * uiState.zoom;
          stage.classList.add('stage-smooth-pan');
          applyCanvasTransform();
          setTimeout(() => stage.classList.remove('stage-smooth-pan'), 360);
          return;
        }

        const stubBtn = e.target.closest('[data-toggle-ancestor-stub]');
        if (stubBtn) {
          e.stopPropagation();
          const pid = stubBtn.dataset.toggleAncestorStub;
          if (isFocusViewActive() && pid === getFocusPersonId()) {
            // Accordion: closing the open branch moves focus up to the parents' line.
            const parentFam = Object.values(appState.families).find(f => (f.children || []).some(c => c.personId === pid));
            const up = parentFam && [parentFam.partner1Id, parentFam.partner2Id].find(x => x && appState.persons[x]);
            if (up) setFocusPerson(up, { recenterOn: pid });
            else showToast('This is the top of this branch. Use "Show full tree" for the overall view.');
          } else {
            setFocusPerson(pid, { enableFocus: true });
          }
          return;
        }

        const quickRelBtn = e.target.closest('[data-quick-rel]');
        if (quickRelBtn) {
          e.stopPropagation();
          const card = quickRelBtn.closest('[data-person-card]');
          const pid = (card && card.dataset.personCard) || appState.selectedPersonId;
          openAddWizard(pid, quickRelBtn.dataset.quickRel);
          return;
        }

        const canvasEditBtn = e.target.closest && e.target.closest('[data-canvas-quick-edit]');
        if (canvasEditBtn) {
          e.stopPropagation();
          const pid = canvasEditBtn.getAttribute('data-canvas-quick-edit');
          if (pid) {
            closeInspector();
            openQuickEditModal(pid);
          }
          return;
        }

        const cardEl = e.target.closest('[data-person-card]');
        if (cardEl) {
          const pid = cardEl.dataset.personCard;
          uiState.editingFactItem = null;
          openInspector(pid, 'profile');
          return;
        }

        const pageBtn = e.target.closest('[data-search-page]');
        if (pageBtn) {
          if (pageBtn.disabled || pageBtn.getAttribute('disabled') !== null) return;
          const dir = pageBtn.getAttribute('data-search-page');
          searchResultPage += dir === 'next' ? 1 : -1;
          renderSearchResults(lastSearchQuery, searchResultPage);
          const input = document.getElementById('search-input');
          if (input) input.focus();
          return;
        }

        const pickBtn = e.target.closest('[data-search-pick]');
        if (pickBtn) {
          const pid = pickBtn.dataset.searchPick;
          searchDropdown.classList.add('hidden');
          document.getElementById('header-search-wrap').classList.remove('search-open');
          document.getElementById('btn-search-toggle').setAttribute('aria-expanded', 'false');
          searchInput.value = '';
          uiState.viewMode = 'canvas';
          uiState.editingFactItem = null;
          if (uiState.focusMode) setFocusPerson(pid, { render: false });
          openInspector(pid, 'profile');
          centerOnPerson(pid, true);
          return;
        }

        const outlineBtn = e.target.closest('[data-outline-person]');
        if (outlineBtn) {
          if (uiState.focusMode) setFocusPerson(outlineBtn.dataset.outlinePerson, { render: false });
          openInspector(outlineBtn.dataset.outlinePerson, 'profile');
          return;
        }

        // Accordion toggles & + Add actions
        const accBtn = e.target.closest('[data-toggle-accordion]');
        if (accBtn) {
          const key = accBtn.dataset.toggleAccordion;
          uiState.accordions[key] = !uiState.accordions[key];
          renderAll();
          return;
        }

        if (e.target.id === 'btn-accordion-add-photo') {
          uiState.accordions.photos = true;
          uiState.showPhotoAddForm = !uiState.showPhotoAddForm;
          renderAll();
          return;
        }
        if (e.target.id === 'btn-cancel-photo-form') {
          uiState.showPhotoAddForm = false;
          renderAll();
          return;
        }
        if (e.target.id === 'btn-accordion-add-bio') {
          uiState.inspectorTab = 'edit';
          renderAll();
          return;
        }
        if (e.target.id === 'btn-accordion-add-family') {
          uiState.inspectorTab = 'add';
          renderAll();
          return;
        }
        if (e.target.id === 'btn-accordion-add-fact') {
          uiState.accordions.facts = true;
          uiState.showFactAddForm = !uiState.showFactAddForm;
          renderAll();
          return;
        }
        if (e.target.id === 'btn-cancel-fact-form') {
          uiState.showFactAddForm = false;
          renderAll();
          return;
        }

        const editFactBtn = e.target.closest('[data-edit-fact-kind]');
        if (editFactBtn) {
          const kind = editFactBtn.dataset.editFactKind;
          const id = editFactBtn.dataset.editFactId;
          if (uiState.editingFactItem && uiState.editingFactItem.kind === kind && uiState.editingFactItem.id === id) {
            uiState.editingFactItem = null;
          } else {
            uiState.editingFactItem = { kind, id };
          }
          renderAll();
          return;
        }
        if (e.target.id === 'btn-cancel-inline-fact') {
          uiState.editingFactItem = null;
          renderAll();
          return;
        }

        const delEventBtn = e.target.closest('[data-delete-event]');
        if (delEventBtn) {
          const evId = delEventBtn.dataset.deleteEvent;
          commitMutation('Deleted life event', s => {
            const p = s.persons[s.selectedPersonId];
            if (p) p.events = (p.events || []).filter(ev => ev.id !== evId);
          });
          uiState.editingFactItem = null;
          renderAll();
          return;
        }

        const delMediaBtn = e.target.closest('[data-delete-media]');
        if (delMediaBtn) {
          const mId = delMediaBtn.dataset.deleteMedia;
          commitMutation('Removed photo', s => {
            const p = s.persons[s.selectedPersonId];
            if (p) p.media = (p.media || []).filter(m => m.id !== mId);
          });
          return;
        }

        // Toggle Email Role (Edit <-> View)
        const toggleEmailBtn = e.target.closest('[data-toggle-email-role]');
        if (toggleEmailBtn) {
          if (!canManageAccess()) {
            showToast('Only the Super Admin can change who may sign in or whether they can edit.');
            return;
          }
          const targetEmail = toggleEmailBtn.dataset.toggleEmailRole.toLowerCase();
          commitMutation(`Toggled access role for ${targetEmail}`, s => {
            const perm = (s.accessControl?.permissions || []).find(pm => pm.email.toLowerCase() === targetEmail);
            if (perm && perm.role !== 'super_admin') {
              perm.role = perm.role === 'edit' ? 'view' : 'edit';
              perm.updatedAt = new Date().toISOString().slice(0, 10);
            }
          }, 'Access Control');
          return;
        }

        const remEmailBtn = e.target.closest('[data-remove-person-email]');
        if (remEmailBtn) {
          const targetEmail = remEmailBtn.dataset.removePersonEmail.toLowerCase();
          commitMutation(`Removed email ${targetEmail}`, s => {
            const p = s.persons[s.selectedPersonId];
            if (p) p.emails = (p.emails || []).filter(em => em.toLowerCase() !== targetEmail);
            if (canManageAccess(s)) {
              s.accessControl.permissions = (s.accessControl.permissions || []).filter(pm => pm.email.toLowerCase() !== targetEmail);
            }
          }, canManageAccess() ? 'Access Control' : 'Tree');
          return;
        }

      });

      // Delegated Form Submissions & Dynamic Select Changes
      document.addEventListener('change', e => {
        const linkSel = e.target.closest && e.target.closest('[data-set-child-linkage]');
        if (linkSel) {
          if (!canEditTree()) return;
          const famId = linkSel.dataset.setChildLinkage;
          const childId = linkSel.dataset.setChildId;
          const linkage = normalizeLinkage(linkSel.value);
          const fam = appState.families[famId];
          const child = appState.persons[childId];
          if (!fam || !child) return;
          commitMutation(`Set ${getDisplayName(child)} as ${childRoleLabel(linkage).toLowerCase()}`, s => {
            const family = s.families[famId];
            if (!family) return;
            family.children = family.children || [];
            const rec = family.children.find(c => c.personId === childId);
            if (rec) rec.linkage = linkage;
            else family.children.push({ personId: childId, linkage });
          }, 'Relationship');
          return;
        }
        const unionSel = e.target.closest && e.target.closest('[data-set-union-status]');
        if (unionSel) {
          if (!canEditTree()) return;
          const famId = unionSel.dataset.setUnionStatus;
          const status = normalizeUnionStatus(unionSel.value);
          const fam = appState.families[famId];
          if (!fam) return;
          commitMutation(`Marked union as ${status}`, s => {
            if (s.families[famId]) s.families[famId].status = status;
          }, 'Relationship');
          return;
        }
        if (e.target.id === 'prov-link-type') {
          const val = e.target.value;
          const assignParents = val === 'adoptive_parents' || val === 'step_parents' || val === 'foster_parents' || val === 'guardian_parents';
          document.getElementById('prov-target-person-wrap')?.classList.toggle('hidden', assignParents);
          document.getElementById('prov-adoptive-fam-wrap')?.classList.toggle('hidden', !assignParents);
          const famLabel = document.querySelector('#prov-adoptive-fam-wrap label');
          if (famLabel) {
            famLabel.textContent = val === 'step_parents' ? 'Select Step Couple / Family Unit'
              : val === 'foster_parents' ? 'Select Foster Couple / Family Unit'
              : val === 'guardian_parents' ? 'Select Guardian Couple / Family Unit'
              : 'Select Adoptive Couple / Family Unit';
          }
          document.getElementById('prov-marriage-meta-wrap')?.classList.toggle('hidden', val !== 'marriage');
        }
      });


      document.addEventListener('change', (e) => {
        if (e.target && (e.target.id === 'ui-language-select' || e.target.id === 'ui-language-select-menu')) {
          setUiLanguage(e.target.value);
        }
      });
      document.addEventListener('click', (e) => {
        const moveUnion = e.target.closest && e.target.closest('[data-move-union]');
        if (moveUnion) {
          if (!canEditTree()) return;
          const famId = moveUnion.dataset.moveUnionFam;
          const personId = moveUnion.dataset.moveUnionPerson;
          const direction = moveUnion.dataset.moveUnion === 'up' ? -1 : 1;
          commitMutation('Reordered marriages', s => {
            applyUnionOrderSwap(s, personId, famId, direction);
          }, 'Relationship');
          return;
        }
        if (e.target && e.target.closest && e.target.closest('.js-photo-camera')) {
          document.getElementById('input-photo-camera')?.click();
        }
        if (e.target && e.target.closest && e.target.closest('.js-photo-gallery')) {
          document.getElementById('input-photo-gallery')?.click();
        }
      });
      document.addEventListener('change', (e) => {
        if (!e.target || (e.target.id !== 'input-photo-camera' && e.target.id !== 'input-photo-gallery')) return;
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        const personId = (typeof appState !== 'undefined' && appState.selectedPersonId) || '';
        if (!file || !personId) {
          if (file && !personId) showToast('Select a person first, then add a photo.');
          return;
        }
        const captionInput = document.querySelector('#form-add-person-photo input[name="caption"]');
        const avatarInput = document.querySelector('#form-add-person-photo input[name="setAsAvatar"]');
        const caption = captionInput ? captionInput.value.trim() : '';
        const setAsAvatar = avatarInput ? avatarInput.checked : true;
        showToast('Resizing and uploading the photo…');
        saveUploadedPortrait(personId, file, { caption, setAsAvatar })
          .then(() => {
            if (typeof uiState !== 'undefined') uiState.showPhotoAddForm = false;
            if (typeof renderAll === 'function') renderAll();
            showToast('Photo uploaded.');
          })
          .catch(err => {
            console.error(err);
            showToast(err && err.message ? err.message : 'Could not upload that photo.');
          });
      });

      document.addEventListener('submit', e => {
        if (e.target.id === 'form-add-person-photo') {
          e.preventDefault();
          const fd = new FormData(e.target);
          const photoUrl = (fd.get('photoUrl') || '').trim();
          const caption = (fd.get('caption') || '').trim();
          const setAsAvatar = fd.get('setAsAvatar') === 'on';
          if (!photoUrl) return;
          if (!safeImageUrl(photoUrl)) {
            showToast('Please use an https:// image link. Data URLs and other addresses are not stored.');
            return;
          }
          commitMutation('Added portrait photo', s => {
            const p = s.persons[s.selectedPersonId];
            if (!p) return;
            p.media = p.media || [];
            p.media.push({ id: generateId('med'), url: photoUrl, caption });
            if (setAsAvatar || !p.photoUrl) p.photoUrl = photoUrl;
          });
          uiState.showPhotoAddForm = false;
          renderAll();
          return;
        }

        if (e.target.id === 'form-add-event') {
          e.preventDefault();
          const fd = new FormData(e.target);
          const type = fd.get('evType') || 'BIRT';
          const date = (fd.get('evDate') || '').trim();
          const place = (fd.get('evPlace') || '').trim();
          commitMutation(`Added ${type} fact`, s => {
            const p = s.persons[s.selectedPersonId];
            if (!p) return;
            p.events = p.events || [];
            const ev = { id: generateId('ev'), type, date, place };
            p.events.push(ev);
            if (type === 'DEAT') p.livingStatus = 'deceased';
          });
          uiState.showFactAddForm = false;
          renderAll();
          return;
        }

        const saveFactForm = e.target.closest('[data-save-fact-kind]');
        if (saveFactForm) {
          e.preventDefault();
          const kind = saveFactForm.dataset.saveFactKind;
          const id = saveFactForm.dataset.saveFactId;
          const fd = new FormData(saveFactForm);
          const factDate = (fd.get('factDate') || '').trim();
          const factPlace = (fd.get('factPlace') || '').trim();

          commitMutation(`Updated ${kind === 'marriage' ? 'marriage' : 'life fact'} details`, s => {
            if (kind === 'event') {
              const p = s.persons[s.selectedPersonId];
              const ev = (p?.events || []).find(item => item.id === id);
              if (ev) {
                ev.date = factDate;
                ev.place = factPlace;
                  }
            } else if (kind === 'marriage') {
              const fam = s.families[id];
              if (fam) {
                fam.marriageDate = factDate;
                fam.marriagePlace = factPlace;
                const status = normalizeUnionStatus(fd.get('unionStatus'));
                fam.status = status;
                if (unionShowsDivorceFields(status)) {
                  fam.divorceDate = (fd.get('divorceDate') || '').trim();
                  fam.divorcePlace = (fd.get('divorcePlace') || '').trim();
                }
              }
            }
          });
          uiState.editingFactItem = null;
          renderAll();
          return;
        }

        if (e.target.id === 'form-add-person-email') {
          e.preventDefault();
          const fd = new FormData(e.target);
          const newEmail = (fd.get('newEmail') || '').trim().toLowerCase();
          if (!newEmail) return;
          const manage = canManageAccess();
          // New person emails are View unless the Super Admin explicitly chooses Edit.
          const emailRole = manage ? (fd.get('emailRole') === 'edit' ? 'edit' : 'view') : null;
          const summary = manage
            ? `Linked Google user ${newEmail} (${emailRole})`
            : `Added email ${newEmail} (sign-in access is granted only by the Super Admin)`;
          commitMutation(summary, s => {
            const p = s.persons[s.selectedPersonId];
            if (!p) return;
            p.emails = p.emails || [];
            if (!p.emails.some(em => em.toLowerCase() === newEmail)) {
              p.emails.push(newEmail);
            }
            if (!canManageAccess(s)) return;
            const perms = s.accessControl.permissions || [];
            const existing = perms.find(pm => pm.email.toLowerCase() === newEmail);
            if (existing) {
              if (existing.role !== 'super_admin') existing.role = emailRole;
              existing.personId = p.id;
            } else {
              perms.push({
                id: generateId('perm'),
                email: newEmail,
                personId: p.id,
                role: isSuperAdminEmail(newEmail, s) ? 'super_admin' : emailRole,
                note: `Tree Member (${getDisplayName(p)})`,
                updatedAt: new Date().toISOString().slice(0, 10)
              });
            }
          }, manage ? 'Access Control' : 'Tree');
          if (!manage) {
            showToast('Email saved on the person. Only the Super Admin can grant sign-in access.');
          }
          return;
        }

        if (e.target.id === 'form-edit-person-profile') {
          e.preventDefault();
          const fd = new FormData(e.target);
          const formRoot = e.target;
          commitMutation('Updated person profile details', s => {
            const p = s.persons[s.selectedPersonId];
            if (!p) return;
            p.given = (fd.get('given') || '').trim();
            p.surname = (fd.get('surname') || '').trim();
            p.altName = (fd.get('altName') || '').trim();
            p.nickname = (fd.get('nickname') || '').trim();
            if (!p.nickname) delete p.nickname;
            commitMrFieldsFromForm(p, {
              givenMr: fd.get('givenMr'),
              surnameMr: fd.get('surnameMr'),
              nicknameMr: fd.get('nicknameMr'),
              altNameMr: fd.get('altNameMr')
            }, { forceManual: mrManualFlagsFrom(formRoot) });
            p.sex = fd.get('sex') || 'U';
            p.livingStatus = fd.get('livingStatus') || 'living';
            const rawPhoto = (fd.get('photoUrl') || '').trim();
            p.photoUrl = rawPhoto && safeImageUrl(rawPhoto) ? rawPhoto : (rawPhoto ? (p.photoUrl || '') : '');
            p.bio = (fd.get('bio') || '').trim();
            applyEditorVitalAndFamily(s, p.id, formRoot);
          });
          clearInspectorEditSnapshot();
          // Saved sections go back to their read-only summaries; stay on Edit.
          const savedKeys = EDIT_SECTIONS.filter((k) => editSectionOpenMap()[k]);
          uiState.editSections = {};
          pendingEditSectionFocus = savedKeys[0] || null;
          renderAll();
          return;
        }

        if (e.target.id === 'form-provision-link') {
          e.preventDefault();
          const fd = new FormData(e.target);
          const linkType = fd.get('linkType');
          const anchorId = appState.selectedPersonId;
          const anchor = appState.persons[anchorId];
          if (!anchor) return;

          if (linkType === 'marriage') {
            const targetId = fd.get('targetPersonId');
            const mDate = (fd.get('marriageDate') || '').trim();
            const mPlace = (fd.get('marriagePlace') || '').trim();
            if (!targetId || targetId === anchorId) return;

            commitMutation(`Provisioned marriage between ${getDisplayName(anchor)} & ${getDisplayName(appState.persons[targetId])}`, s => {
              let existingFam = Object.values(s.families).find(f =>
                (f.partner1Id === anchorId && f.partner2Id === targetId) ||
                (f.partner1Id === targetId && f.partner2Id === anchorId)
              );
              if (!existingFam) {
                const famId = generateId('f');
                s.families[famId] = {
                  id: famId,
                  partner1Id: anchorId,
                  partner2Id: targetId,
                  marriageDate: mDate,
                  marriagePlace: mPlace,
                  status: 'married',
                  children: []
                };
              } else {
                if (mDate) existingFam.marriageDate = mDate;
                if (mPlace) existingFam.marriagePlace = mPlace;
              }
            }, 'Relationship');
          } else if (linkType === 'adopt_child' || linkType === 'step_child' || linkType === 'foster_child' || linkType === 'guardian_child') {
            const childId = fd.get('targetPersonId');
            const linkage = linkType === 'step_child' ? 'step' : linkType === 'foster_child' ? 'foster' : linkType === 'guardian_child' ? 'guardian' : 'adoptive';
            if (!childId || childId === anchorId) return;
            if (wouldCreateAncestorCycle(anchorId, childId)) {
              showToast(linkage === 'step' ? 'Blocked: Cannot add an ancestor as a stepchild (would create a circular loop).' : 'Blocked: Cannot adopt an ancestor (would create a circular loop).');
              return;
            }
            const verb = linkage === 'step' ? 'stepchild link' : 'adoption';
            commitMutation(`Provisioned ${verb} of ${getDisplayName(appState.persons[childId])} by ${getDisplayName(anchor)}`, s => {
              let fam = Object.values(s.families).find(f => f.partner1Id === anchorId || f.partner2Id === anchorId);
              if (!fam) {
                const famId = generateId('f');
                fam = { id: famId, partner1Id: anchorId, partner2Id: null, marriageDate: '', marriagePlace: '', status: 'married', children: [] };
                s.families[famId] = fam;
              }
              fam.children = fam.children || [];
              const rec = fam.children.find(c => c.personId === childId);
              if (rec) rec.linkage = linkage;
              else fam.children.push({ personId: childId, linkage });
            }, 'Relationship');
          } else if (linkType === 'adoptive_parents' || linkType === 'step_parents' || linkType === 'foster_parents' || linkType === 'guardian_parents') {
            const famId = fd.get('targetFamilyId');
            const fam = appState.families[famId];
            const linkage = linkType === 'step_parents' ? 'step' : linkType === 'foster_parents' ? 'foster' : linkType === 'guardian_parents' ? 'guardian' : 'adoptive';
            if (!fam) return;
            if ((fam.partner1Id && wouldCreateAncestorCycle(fam.partner1Id, anchorId)) ||
                (fam.partner2Id && wouldCreateAncestorCycle(fam.partner2Id, anchorId))) {
              showToast(linkage === 'step' ? 'Blocked: Cannot assign descendants as step-parents.' : 'Blocked: Cannot assign descendants as adoptive parents.');
              return;
            }
            commitMutation(`Assigned ${linkage === 'step' ? 'step-parents' : 'adoptive parents'} to ${getDisplayName(anchor)}`, s => {
              const targetFam = s.families[famId];
              if (!targetFam) return;
              targetFam.children = targetFam.children || [];
              const rec = targetFam.children.find(c => c.personId === anchorId);
              if (rec) rec.linkage = linkage;
              else targetFam.children.push({ personId: anchorId, linkage });
            }, 'Relationship');
          }
          uiState.inspectorTab = 'profile';
          renderAll();
          return;
        }

      });

      let resizeTimer = null;
      let lastFitWidth = window.innerWidth;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          const ae = document.activeElement;
          const typing = ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName);
          const widthChange = Math.abs(window.innerWidth - lastFitWidth);
          if (typing || widthChange < 40) return; // e.g. on-screen keyboard or URL bar showing/hiding
          lastFitWidth = window.innerWidth;
          if (isAuthorizedViewer() && uiState.viewMode === 'canvas') fitTreeToScreen();
        }, 180);
      });
    }


    /* =====================================================================
     * ACCESSIBLE MODAL HELPER (shared by Admin Panel & Family Tree)
     * Escape closes the top-most dialog, Tab is trapped inside it, focus is
     * moved into the dialog on open and restored to the opener on close.
     * ===================================================================== */
    const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function initAccessibleModals(modalIds, onEscapeWithoutModal, closeHandlers = {}) {
      const lastFocus = new Map();
      const getVisibleFocusables = (root) => Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR))
        .filter(n => n.offsetParent !== null || n === document.activeElement);

      modalIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        const heading = el.querySelector('h2, h3');
        if (heading) {
          if (!heading.id) heading.id = `${id}-heading`;
          el.setAttribute('aria-labelledby', heading.id);
        }
        let wasHidden = el.classList.contains('hidden');
        new MutationObserver(() => {
          const hidden = el.classList.contains('hidden');
          if (hidden === wasHidden) return;
          wasHidden = hidden;
          if (!hidden) {
            lastFocus.set(id, document.activeElement);
            requestAnimationFrame(() => {
              if (el.contains(document.activeElement)) return;
              const first = getVisibleFocusables(el)[0];
              if (first) first.focus();
            });
          } else {
            const prev = lastFocus.get(id);
            if (prev && document.contains(prev) && typeof prev.focus === 'function') prev.focus();
          }
        }).observe(el, { attributes: true, attributeFilter: ['class'] });

        // Click on the dimmed backdrop (not inside the card) closes the dialog
        let downOnBackdrop = false;
        el.addEventListener('mousedown', e => { downOnBackdrop = e.target === el; });
        el.addEventListener('click', e => {
          if (downOnBackdrop && e.target === el) {
            if (typeof closeHandlers[id] === 'function') closeHandlers[id]();
            else el.classList.add('hidden');
          }
          downOnBackdrop = false;
        });
      });

      document.addEventListener('keydown', e => {
        const openModals = modalIds
          .map(mid => document.getElementById(mid))
          .filter(m => m && !m.classList.contains('hidden'));
        const top = openModals[openModals.length - 1];
        if (!top) {
          if (e.key === 'Escape' && typeof onEscapeWithoutModal === 'function') onEscapeWithoutModal(e);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          const closer = closeHandlers[top.id];
          if (typeof closer === 'function') closer();
          else top.classList.add('hidden');
          return;
        }
        if (e.key === 'Tab') {
          const items = getVisibleFocusables(top);
          if (items.length === 0) return;
          const first = items[0];
          const last = items[items.length - 1];
          if (!top.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          } else if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      });
    }


    /* =====================================================================
     * HEADER OVERFLOW ("More") MENU: narrow screens only
     * Items proxy the real header buttons, so every action keeps its handler.
     * ===================================================================== */
    function isStateHidden(el, stopAt) {
      for (let n = el; n && n !== stopAt; n = n.parentElement) {
        if (n.classList.contains('auth-hidden')) return true;
        if (n.classList.contains('hidden') && !n.hasAttribute('data-responsive')) return true;
      }
      return false;
    }

    function initHeaderOverflowMenu(btnId, menuId, rootId) {
      const btn = document.getElementById(btnId);
      const menu = document.getElementById(menuId);
      const root = document.getElementById(rootId) || document.body;
      if (!btn || !menu) return;
      const items = () => Array.from(menu.querySelectorAll('[data-proxy-for]'));
      const visibleItems = () => items().filter(it => !it.hidden && it.offsetParent !== null && !it.disabled);
      const sync = () => {
        items().forEach(it => {
          const target = document.getElementById(it.dataset.proxyFor);
          const unavailable = !target || isStateHidden(target, root.parentElement);
          it.hidden = unavailable;
          it.disabled = Boolean(target && target.disabled);
          if (target && it.hasAttribute('aria-checked')) {
            it.setAttribute('aria-checked', String(target.getAttribute('aria-pressed') === 'true'));
          }
          const labelSrc = it.dataset.labelFrom && document.getElementById(it.dataset.labelFrom);
          const labelDst = it.querySelector('[data-label-slot]');
          if (labelSrc && labelDst) labelDst.textContent = labelSrc.textContent.trim();
        });
        // Hide group separators that have nothing visible after them
        menu.querySelectorAll('[data-menu-sep]').forEach(sep => {
          let n = sep.nextElementSibling;
          let any = false;
          while (n && !n.hasAttribute('data-menu-sep')) {
            if (n.hasAttribute('data-proxy-for') && !n.hidden && getComputedStyle(n).display !== 'none') any = true;
            n = n.nextElementSibling;
          }
          sep.hidden = !any;
        });
      };
      const close = (returnFocus) => {
        if (menu.classList.contains('hidden')) return;
        menu.classList.add('hidden');
        btn.setAttribute('aria-expanded', 'false');
        if (returnFocus) btn.focus();
      };
      const open = () => {
        sync();
        menu.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
        const first = visibleItems()[0];
        if (first) first.focus();
      };
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (menu.classList.contains('hidden')) open(); else close(false);
      });
      menu.addEventListener('click', (e) => {
        const it = e.target.closest('[data-proxy-for]');
        if (!it || it.disabled) return;
        e.stopPropagation();
        close(false);
        const target = document.getElementById(it.dataset.proxyFor);
        if (target) target.click();
      });
      menu.addEventListener('keydown', (e) => {
        const list = visibleItems();
        const idx = list.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); (list[(idx + 1) % list.length] || list[0])?.focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); (list[(idx - 1 + list.length) % list.length] || list[0])?.focus(); }
        else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
        else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
        else if (e.key === 'Tab') { close(false); }
      });
      document.addEventListener('click', (e) => {
        if (!menu.contains(e.target) && e.target !== btn) close(false);
      });
      window.addEventListener('resize', () => close(false));
    }

    initEvents();
    initQuickEdit();
    initEditSectionsAndWizard();
    initHeaderOverflowMenu('btn-header-more', 'header-more-menu', 'app-header');

    initAccessibleModals(['modal-dialog', 'modal-kinship', 'modal-quick-edit', 'modal-unsaved'], () => {
      const menu = document.getElementById('insp-more-menu');
      const search = document.getElementById('search-results-dropdown');
      const pop = document.getElementById('popover-gen-depth');
      if (menu && !menu.classList.contains('hidden')) { menu.classList.add('hidden'); return; }
      if (search && !search.classList.contains('hidden')) { search.classList.add('hidden'); return; }
      if (pop && !pop.classList.contains('hidden')) { pop.classList.add('hidden'); return; }
      if (uiState.inspectorOpen) requestCloseInspector();
    }, {
      'modal-quick-edit': () => { requestCloseQuickEdit(); },
      'modal-unsaved': () => { settleUnsavedDialog(false); }
    });
    function mrManualFlagsFrom(root) {
      const flags = {};
      if (!root) return flags;
      for (const { mr } of MR_NAME_PAIRS) {
        const el = root.querySelector(`[name="${mr}"]`) || document.getElementById({
          givenMr: 'qe-given-mr', surnameMr: 'qe-surname-mr', nicknameMr: 'qe-nickname-mr', altNameMr: 'qe-alt-mr'
        }[mr] || '');
        if (el && el.dataset && el.dataset.mrManual === '1') flags[mr] = true;
      }
      return flags;
    }

    function mrGoogleTargetInput(wrap) {
      const form = (wrap && wrap.closest('form')) || document;
      const toName = wrap.getAttribute('data-mr-google') || '';
      let dst = form.querySelector(`[name="${toName}"]`);
      if (!dst) {
        const idMap = { givenMr: 'qe-given-mr', surnameMr: 'qe-surname-mr', nicknameMr: 'qe-nickname-mr', altNameMr: 'qe-alt-mr' };
        dst = document.getElementById(idMap[toName] || '');
      }
      return dst;
    }

    function mrGoogleLatinValue(wrap) {
      const form = (wrap && wrap.closest('form')) || document;
      const fromName = wrap.getAttribute('data-mr-from') || '';
      const src = form.querySelector(`[name="${fromName}"]`) || document.getElementById(fromName);
      return src ? String(src.value || '').trim() : '';
    }

    function setMrGoogleStatus(wrap, text) {
      const el = wrap && wrap.querySelector('[data-mr-google-status]');
      if (!el) return;
      const msg = String(text || '').trim();
      el.textContent = msg;
      el.classList.toggle('hidden', !msg);
    }

    function renderMrGoogleChips(wrap, suggestions) {
      const box = wrap && wrap.querySelector('[data-mr-google-chips]');
      if (!box) return;
      box.innerHTML = '';
      for (const s of suggestions || []) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.setAttribute('data-mr-google-chip', '');
        chip.setAttribute('lang', 'mr');
        chip.className = 'px-2 py-0.5 text-xs rounded-full border border-stone-300 bg-white text-slate-800 hover:bg-parchment-50';
        chip.textContent = s;
        box.appendChild(chip);
      }
    }

    document.addEventListener('click', async (e) => {
      const chipBtn = e.target.closest('[data-mr-google-chip]');
      if (chipBtn) {
        e.preventDefault();
        const wrap = chipBtn.closest('[data-mr-google-wrap]');
        const dst = mrGoogleTargetInput(wrap);
        if (!dst) return;
        dst.value = chipBtn.textContent || '';
        dst.dataset.mrManual = '1';
        dst.dispatchEvent(new Event('input', { bubbles: true }));
        setMrGoogleStatus(wrap, 'Selected. This spelling will be kept as a manual edit.');
        return;
      }
      const gbtn = e.target.closest('[data-mr-google-btn]');
      if (gbtn) {
        e.preventDefault();
        if (gbtn.disabled) return;
        const wrap = gbtn.closest('[data-mr-google-wrap]');
        if (!wrap) return;
        const latin = mrGoogleLatinValue(wrap);
        renderMrGoogleChips(wrap, []);
        if (!latin) {
          setMrGoogleStatus(wrap, googleMrStatusMessage('empty'));
          return;
        }
        gbtn.disabled = true;
        setMrGoogleStatus(wrap, 'Looking up…');
        const result = await fetchGoogleMrSuggestions(latin);
        gbtn.disabled = false;
        if (!result.ok) {
          setMrGoogleStatus(wrap, googleMrStatusMessage(result.reason));
          return;
        }
        renderMrGoogleChips(wrap, result.suggestions);
        setMrGoogleStatus(wrap, '');
        return;
      }
    });

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mr-suggest]');
      if (!btn) return;
      e.preventDefault();
      const form = btn.closest('form') || document;
      const fromName = btn.getAttribute('data-mr-from') || '';
      const toName = btn.getAttribute('data-mr-suggest') || '';
      const src = form.querySelector(`[name="${fromName}"]`) || document.getElementById(fromName);
      let dst = form.querySelector(`[name="${toName}"]`);
      if (!dst) {
        const idMap = { givenMr: 'qe-given-mr', surnameMr: 'qe-surname-mr', nicknameMr: 'qe-nickname-mr', altNameMr: 'qe-alt-mr' };
        dst = document.getElementById(idMap[toName] || '');
      }
      if (!dst) return;
      const latin = src ? src.value : '';
      const fieldMap = { givenMr: 'given', surnameMr: 'surname', nicknameMr: 'nickname', altNameMr: 'altName' };
      const field = fieldMap[toName] || '';
      const sexEl = form.querySelector('select[name="sex"], input[name="sex"]:checked, input[name="qeSex"]:checked, input[name="wzSex"]');
      const sex = sexEl ? sexEl.value : '';
      dst.value = transliterateToMr(latin, { sex, field });
      dst.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Test-only hook: compiled in only for `vite build --mode test` (dist-test/).
    // Production builds define __OSR_TEST_HOOKS__ as false, so this block is dropped.
    if (__OSR_TEST_HOOKS__) {
      window.__TREE = {
        setShareStore(store) { shareStore = store; },
        loadGuest(guestDocData, { email = '', uid = 'anon-uid' } = {}) {
          firebaseUser = { uid, email: email || null, isAnonymous: !email, emailVerified: Boolean(email) };
          sessionAuth = { email: email || '', displayName: '', photoURL: '', isAuthenticated: Boolean(email) };
          const st = guestStateFromDoc(guestDocData);
          applyGuestState(st, 'test-token');
          return Object.keys(appState.persons).length;
        },
        enterGuestView: (user, token) => enterGuestView(user, token, authGeneration),
        guestSession: () => ({ ...guestSession }),
        openSuggestChange,
        submitSuggestChange,
        openSuggestNewRelative,
        submitSuggestNewRelative,
        openSuggestDelete,
        submitSuggestDelete,
        refreshGuestViewIfShared,
        canSuggestChanges,
        viewRootPersonId,
        sessionShareFocusId: () => sessionShareFocusId,
        setSessionShareFocusId: (id) => persistShareFocus(id),
        captureShareFocusFromUrl,
        getState: () => appState,
        getUi: () => uiState,
        // Swap in a lock manager (tests pass a fake that mimics src/edit-locks.js).
        setEditLockManager(manager) { stopEditLocks(); editLockManager = manager; if (manager && manager.watch) manager.watch(); renderAll(); },
        applyEditLockUi: () => applyEditLockUi(),
        assembleStateFromDocs,
        prepareMainWrite,
        setLatestMainData: (d) => { latestMainData = d; },
        load(state) {
          guestSession = { active: false, token: '', status: '' };
          appState = normalizeAppState(JSON.parse(JSON.stringify(state)));
          const email = (appState.superAdminEmail || getConfiguredSuperAdminEmail() || 'owner@example.com').toLowerCase();
          appState.superAdminEmail = email;
          firebaseUser = { email, uid: 'test-uid', emailVerified: true };
          sessionAuth.isAuthenticated = true;
          sessionAuth.email = email;
          firestoreAccessDenied = false;
          delete uiState.privacyMode;
          delete uiState.revealLivingInInspector;
          invalidateTreeLayoutCache();
          renderAll();
          return { people: Object.keys(appState.persons).length };
        },
        renderAll,
        openInspector,
        closeInspector,
        openQuickEditModal,
        closeQuickEditModal,
        addNewRelativeToPerson,
        openAddWizard,
        saveAddWizard,
        toggleEditSection,
        wizardState: () => uiState.addWizard,
        applySpouseNameDefaults,
        defaultSurnameForNewChild,
        transliterateToMr,
        applyAutoMarathiNames,
        formatDisplayName,
        commitMrField,
        getSiteTitle,
        getInviterDisplayName,
        buildTreeInviteMessage,
        buildGmailComposeUrl,
        openTreeInviteCompose,
        qeInviteToSite,
        dateStringToQe,
        qeToDateString,
        normalizeUnionStatus,
        unionLineStyle,
        unionSpouseHeading,
        unionStatusLabel,
        undo,
        redo,
        setView(mode) { uiState.viewMode = mode; renderAll(); },
        setZoom(z) { uiState.zoom = z; applyCanvasTransform(); },
        fitTreeToScreen,
        goToCentralPerson,
        centerOnPerson,
        measureCanvasRender,
        invalidateTreeLayoutCache,
        normalizeLinkage,
        childRoleLabel,
        parentRoleLabel,
        qualifyKinTitle,
        computeKinship,
        encodeKinshipPattern,
        formatKinshipOfSentence,
        formatKinshipYourSentence,
        formatKinshipInspectorLabel,
        refreshKinshipBanner,
        birthPartsOf,
        computeTreeLayout,
        isKinshipRouteViewActive,
        getRoutePersonIds,
        assignRouteGenerations,
        sharedParentIds,
        unionsForPerson,
        applyUnionOrderSwap,
        comparePersonUnions,
        getUiLanguage,
        setUiLanguage,
        t,
        applyI18n,
        getCardLifespanLabel,
        getVitalSummary,
        getHeaderVitalLine,
        getDisplayName,
        isDeceased,
        getDeceasedLabel,
        deceasedCornerHtml,
        commitMutation,
        findDuplicatePairs,
        mergePeopleIntoState,
        planFamilyLinkTidy,
        applyFamilyLinkTidy,
        runFamilyLinkTidy,
        openMergeDuplicatesDialog,
        compressImageBlob,
        collectInlinePhotos,
        setTestStorageUpload,
        setTestStorageDelete,
        isOurStoragePortraitUrl,
        storagePathFromPortraitUrl,
        collectOurPortraitUrlsFromState,
        cleanupOrphanStoragePortraits,
        deleteOurStoragePortrait,
        isOfflineWriteError,
        formatFirestoreError,
        OFFLINE_SAVE_MESSAGE,
        openFirestoreDatabase,

        isAppCheckConfigured,
        getAppCheckOptions,
        startAppCheckIfConfigured,
        migrateInlinePhotos,
        saveUploadedPortrait,
        captureDomainSnapshot,
        estimateAllStorage,
        prepareLogWrite,
        compactChangeLogEvents,
        reconstructStateBeforeEntry,
        getEntryDiff,
        entryIsRevertible,
        computeDomainDiff,
        applyDomainDiffToSnap,
        appendChangeLogEntry,
        assignLogCheckpoints,
        LOG_CHECKPOINT_LIMIT,
        setTestWrite(fn) { testWriteImpl = fn; },
        getLatestLog: () => latestLogData,
        getLatestMain: () => latestMainData,
        persistState,
        focusNeighborPersonCard,
        openPrintTreeDialog,
        closePrintTreeDialog,
        printTreeView,
        searchPeople,
        renderSearchResults,
        SEARCH_PAGE_SIZE,
        recordAppError,
        loadAppErrorLog,
        clearAppErrorLog,
        flushSave: () => saveChain,
        setPendingLogMigration(v) { pendingLogMigration = Boolean(v); }
      };
    }

    function registerPwa() {
      try {
        if (!('serviceWorker' in navigator)) return;
        const host = location.hostname;
        const ok = location.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1';
        if (!ok) return;
        const swUrl = new URL('/sw.js', location.origin).href;
        navigator.serviceWorker.register(swUrl, { scope: '/' }).catch(() => {});
      } catch (e) {}
    }
    ensureLanguageSwitcher();
    applyI18n(document);
    registerPwa();

    const params = new URLSearchParams(location.search);
    if (__OSR_TEST_HOOKS__ && params.get('test') === '1') {
      renderAll();
    } else {
      renderAll();
      initFirebaseAndPersistence();
    }
  