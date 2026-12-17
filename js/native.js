/* SIK ROYAL — bridge to the Android shell (window.SikNative, see MainActivity.kt).
 * In a desktop browser the same calls degrade gracefully so the game is testable anywhere. */
(function (root) {
  'use strict';
  const SR = root.SR = root.SR || {};
  const has = () => typeof root.SikNative !== 'undefined';
  const N = {
    get available() { return has(); },
    info() {
      if (has()) { try { return JSON.parse(root.SikNative.appInfo()); } catch (e) { } }
      return { versionName: 'Web', versionCode: 0, updates: false };
    },
    vibrate(ms) { try { if (has()) root.SikNative.vibrate(ms); else if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { } },
    checkUpdate(manual) { if (has()) root.SikNative.checkUpdate(!!manual); else if (manual) N.emit('update', { status: 'unavailable', message: 'The web version updates itself every time you open it.' }); },
    downloadUpdate() { if (has()) root.SikNative.downloadUpdate(); },
    installUpdate() { if (has()) root.SikNative.installUpdate(); },
    openUnknownSources() { if (has()) root.SikNative.openUnknownSources(); },
    exit() { if (has()) root.SikNative.exitApp(); },
    listeners: {},
    on(type, fn) { (N.listeners[type] = N.listeners[type] || []).push(fn); },
    emit(type, data) { (N.listeners[type] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); },
  };
  // Called by the Android side: SRNativeEvent("update", "{...json...}")
  root.SRNativeEvent = function (type, json) { let d = json; try { d = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { } N.emit(type, d); };
  root.SRSetInsets = function (top, bottom) {
    document.documentElement.style.setProperty('--sat', top + 'px');
    document.documentElement.style.setProperty('--sab', bottom + 'px');
    if (SR.Battle && SR.Battle.active) setTimeout(() => SR.Battle.resize(), 50);
  };
  SR.Native = N;
})(typeof self !== 'undefined' ? self : this);
