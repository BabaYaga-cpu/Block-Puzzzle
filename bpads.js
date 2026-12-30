/* GridShift advertising gate. Units and test mode come from build-config.js.
 * Under-18/unknown: no UMP or Mobile Ads calls. Adults: fresh UMP check on
 * every launch, then initialization, then non-personalized General ads.
 * Age bracket stays on this device; never uploaded to the game server.
 */
(function () {
  'use strict';
  var plugins = window.Capacitor && window.Capacitor.Plugins;
  var AdMob = plugins && plugins.AdMob;
  if (!AdMob) return;
  var KEY = 'gridshift_ad_audience_v1';
  var ADS = window.GRIDSHIFT_CONFIG.ads;
  var UNITS = ADS.units, TESTING = ADS.testing; // An empty unit keeps that ad type off.
  var S = {allowed:false, stopped:false, checking:false, ready:{rewarded:false,interstitial:false}, loading:{rewarded:false,interstitial:false}, timers:{}, resolve:null, gotReward:false, showing:false, privacy:'UNKNOWN', status:'Ads are off until privacy checks finish.'};
  function setShowing(on){S.showing=on;if(window.Music)window.Music.adShowing(on);}   // no music over an ad
  var serverVerification = null;
  async function verificationMode() {
    try {
      if(typeof window.netFetch!=='function')return;
      var response=await window.netFetch('/ads/verification-mode');
      if(response.ok)serverVerification=(await response.json()).required===true;
    }catch(_){} // Unknown mode keeps rewarded ads unavailable; never bypass verification.
    if(serverVerification===null&&allowed()&&!S.timers.verification)S.timers.verification=setTimeout(function(){S.timers.verification=null;verificationMode();},30000);
  }
  async function verifiedResult(token) {
    for(var attempt=0;attempt<15;attempt++) {
      try {
        var response=await window.netFetch('/ads/intent/'+token);
        if(response.ok && (await response.json()).redeemed) {
          setTimeout(function(){if(typeof window.netResync==='function')window.netResync();},250);
          return true;
        }
        if(response.status===404)break;
      }catch(_){}
      await new Promise(function(resolve){setTimeout(resolve,2000);});
    }
    if(typeof window.toast==='function')window.toast('Reward verification is pending. Your coins will sync when confirmed.');
    setTimeout(function(){if(typeof window.netResync==='function')window.netResync();},15000);
    return false;
  }
  function audience() { try {var v=localStorage.getItem(KEY);return ['under13','13to15','16to17','adult','unknown'].includes(v)?v:null;} catch (_) {return 'unknown';} }
  function saveAudience(v) {try {localStorage.setItem(KEY,v);}catch(_){} }
  function notify() { window.dispatchEvent(new Event('bpAdsPrivacyChanged')); }
  function setStatus(text) { S.status=text;notify(); }
  function settle(earned) {var r=S.resolve;S.resolve=null;S.gotReward=false;if(r)r(!!earned);}
  function stop(text) {
    S.stopped=true;S.allowed=false;
    ['rewarded','interstitial','verification'].forEach(function(t){S.ready[t]=false;clearTimeout(S.timers[t]);});
    settle(false);setStatus(text);
  }
  function allowed() { return S.allowed&&!S.stopped&&audience()==='adult'; }
  function retry(type) {if(!allowed()||S.timers[type])return;S.timers[type]=setTimeout(function(){S.timers[type]=null;load(type);},30000);}
  function load(type) {
    if(!UNITS[type]||!allowed()||S.loading[type]||S.ready[type])return;
    S.loading[type]=true;
    var method=type==='rewarded'?'prepareRewardVideoAd':'prepareInterstitial';
    AdMob[method]({adId:UNITS[type],npa:true,isTesting:TESTING,immersiveMode:true}).catch(function(){S.loading[type]=false;retry(type);});
  }
  async function listeners() {
    var events = {
      onRewardedVideoAdLoaded:function(){S.loading.rewarded=false;S.ready.rewarded=allowed();},
      onRewardedVideoAdFailedToLoad:function(){S.loading.rewarded=false;S.ready.rewarded=false;retry('rewarded');},
      onRewardedVideoAdReward:function(){if(S.resolve&&allowed())S.gotReward=true;},
      onRewardedVideoAdDismissed:function(){setShowing(false);settle(S.gotReward);S.ready.rewarded=false;load('rewarded');},
      onRewardedVideoAdFailedToShow:function(){setShowing(false);settle(false);S.ready.rewarded=false;load('rewarded');},
      interstitialAdLoaded:function(){S.loading.interstitial=false;S.ready.interstitial=allowed();},
      interstitialAdFailedToLoad:function(){S.loading.interstitial=false;S.ready.interstitial=false;retry('interstitial');},
      interstitialAdDismissed:function(){setShowing(false);S.ready.interstitial=false;if(allowed()&&typeof window.bpInterstitialDismissed==='function')window.bpInterstitialDismissed();load('interstitial');},
      interstitialAdFailedToShow:function(){setShowing(false);S.ready.interstitial=false;load('interstitial');}
    };
    await Promise.all(Object.keys(events).map(function(name){return AdMob.addListener(name,events[name]);}));
  }
  async function start() {
    if(S.checking||S.allowed||S.stopped)return;
    if(audience()!=='adult'){setStatus('Advertising is off on this device.');return;}
    S.checking=true;
    try {
      var info=await AdMob.requestConsentInfo({tagForUnderAgeOfConsent:false});
      if(S.stopped)return;
      // The plugin calls UMP loadAndShowConsentFormIfRequired, a no-op if no form is required.
      info=await AdMob.showConsentForm();
      S.privacy=info.privacyOptionsRequirementStatus||'UNKNOWN';
      if(S.stopped||info.canRequestAds!==true){setStatus('Ads remain off because the privacy check did not allow requests.');return;}
      await listeners();
      if(S.stopped)return;
      await AdMob.initialize({tagForChildDirectedTreatment:false,tagForUnderAgeOfConsent:false,maxAdContentRating:'General',initializeForTesting:TESTING||ADS.testDevices.length>0,testingDevices:ADS.testDevices});
      if(S.stopped)return;
      S.allowed=true;setStatus(TESTING?'Non-personalized test ads enabled.':'Non-personalized ads enabled.');
      await verificationMode();
      load('rewarded');load('interstitial');
    } catch (_) {stop('Ads are off: privacy services could not be reached. Try again next time you open the game.');}
    finally {S.checking=false;}
  }
  async function privacyOptions() {
    if(S.showing)return 'Please close the ad first.';
    if(audience()!=='adult')return 'Advertising is off on this device. No advertising consent is requested.';
    if(S.checking)return 'The privacy check is still running. Please try again shortly.';
    // Never show a cached ad after preferences change. Reloading requires a new app session.
    stop('Ads are off for this session. Your privacy choices will be checked next launch.');
    S.checking=true;
    try {
      var info=await AdMob.requestConsentInfo({tagForUnderAgeOfConsent:false});
      if(info.privacyOptionsRequirementStatus==='REQUIRED')await AdMob.showPrivacyOptionsForm();
      else if(info.status==='REQUIRED')await AdMob.showConsentForm();
      else return 'Google does not require an advertising privacy form here. Ads remain off for this session.';
      return 'Privacy choices updated. Ads remain off until the next launch.';
    }catch(_){return 'Could not open Google privacy options. Ads remain off. Please try again later.';}
    finally{S.checking=false;}
  }
  window.BPAdsBridge = {
    requiresServerVerification:function(){return serverVerification===true;},
    isReady:function(t){return allowed()&&!S.showing&&!!S.ready[t]&&(t!=='rewarded'||serverVerification!==null);},
    showRewarded:async function(placement,level){
      if(!allowed()||!S.ready.rewarded||S.showing||serverVerification===null)return false;
      S.ready.rewarded=false;setShowing(true);
      var token=null;
      if(serverVerification&&placement==='double') {   // only coins need proof
        try {
          var response=await window.netFetch('/ads/intent',{method:'POST',body:JSON.stringify({level:level})});
          if(!response.ok)throw new Error('Reward intent unavailable');
          var intent=await response.json();
          if(intent.redeemed){setShowing(false);load('rewarded');if(typeof window.netResync==='function')window.netResync();return false;}
          token=intent.token;
          if(!allowed())throw new Error('Ads disabled');
          await AdMob.prepareRewardVideoAd({adId:UNITS.rewarded,npa:true,isTesting:TESTING,immersiveMode:true,ssv:{customData:token}});
          if(!allowed())throw new Error('Ads disabled');
          S.ready.rewarded=false;
        }catch(_){setShowing(false);S.ready.rewarded=false;load('rewarded');return false;}
      }
      var earned=await new Promise(function(resolve){S.resolve=resolve;S.gotReward=false;AdMob.showRewardVideoAd().catch(function(){setShowing(false);settle(false);load('rewarded');});});
      return earned&&token ? verifiedResult(token) : earned;
    },
    showInterstitial:function(){
      if(!allowed()||!S.ready.interstitial||S.showing)return false;
      S.ready.interstitial=false;setShowing(true);
      AdMob.showInterstitial().catch(function(){setShowing(false);load('interstitial');});return true;
    },
    privacyStatus:function(){return S.status;},
    showPrivacyOptions:privacyOptions,
    disableOnSharedDevice:function(){saveAudience('unknown');stop('Advertising is off on this shared device.');}
  };
  function mountPrivacy() {
    var settings=document.querySelector('#settings-scrim .modal');
    if(settings){
      var title=document.createElement('h3'),row=document.createElement('section');
      title.className='set-title';title.textContent='Advertising privacy';row.className='set-group';
      row.innerHTML='<div class="set-row"><p id="ad-privacy-status" class="set-sub"></p></div><button class="set-link" id="ad-privacy-options">Privacy options</button><button class="set-link" id="ad-shared-device">Turn off ads on this device</button>';
      var advanced=Array.from(settings.querySelectorAll('.set-title')).pop();
      settings.insertBefore(title,advanced);settings.insertBefore(row,advanced);
      var status=row.querySelector('#ad-privacy-status');
      var renderStatus=function(){status.textContent=S.status;};renderStatus();window.addEventListener('bpAdsPrivacyChanged',renderStatus);
      row.querySelector('#ad-privacy-options').onclick=async function(){this.disabled=true;status.textContent=await privacyOptions();this.disabled=false;};
      row.querySelector('#ad-shared-device').onclick=function(){window.BPAdsBridge.disableOnSharedDevice();};
    }
    if(audience()){start();return;}
    var dialog=document.createElement('dialog');dialog.id='ad-age-screen';
    dialog.style.cssText='background:var(--panel,#faf9f6);color:var(--text,#222);border:1px solid var(--line,#ccc);border-radius:16px;padding:24px;width:calc(100% - 32px);max-width:380px;max-height:85dvh;';
    dialog.innerHTML='<h2 style="margin-top:0">Your age group</h2><p style="font-size:14px;line-height:1.5">Choose your age group to set up the game. This choice stays on this device.</p><label for="ad-age-choice">Age group</label><select id="ad-age-choice" style="display:block;width:100%;min-height:48px;margin:12px 0 20px;font:inherit;background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:8px"><option value="" disabled selected>Select your age group</option><option value="under13">Under 13</option><option value="13to15">13–15</option><option value="16to17">16–17</option><option value="adult">18 or older</option><option value="unknown">Prefer not to say</option></select><button class="modal-btn primary" id="ad-age-continue" disabled style="width:100%">Continue</button>';
    dialog.setAttribute('aria-label','Your age group');document.body.appendChild(dialog);
    var choice=dialog.querySelector('select'),next=dialog.querySelector('button');
    next.style.opacity='0.5';
    choice.onchange=function(){next.disabled=!choice.value;next.style.opacity=choice.value?'1':'0.5';};
    function complete(value){saveAudience(value);dialog.close();dialog.remove();start();}
    next.onclick=function(){if(choice.value)complete(choice.value);};
    dialog.addEventListener('cancel',function(e){e.preventDefault();complete('unknown');});
    dialog.showModal();
  }
  // Preserve the native back/resume behavior. Closing the age screen chooses the private default.
  var App=plugins.App;
  if(App&&App.addListener){
    App.addListener('backButton',function(){
      var age=document.getElementById('ad-age-screen');
      if(age&&age.open){age.dispatchEvent(new Event('cancel',{cancelable:true}));return;}
      var consumed=false;try{consumed=typeof window.handleNativeBack==='function'&&window.handleNativeBack();}catch(_){}
      if(!consumed&&App.minimizeApp)App.minimizeApp();
    });
    App.addListener('appStateChange',function(st){if(st&&st.isActive&&typeof window.netResume==='function'){try{window.netResume();}catch(_){}}});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountPrivacy,{once:true});else mountPrivacy();
})();
