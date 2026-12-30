/* Google Play bridge: finish only after durable server delivery. */
(function () {
  var consumables = ["coins_small", "coins_medium", "coins_large", "starter_pack", "premium_bundle"];
  var permanent = ["no_ads"];
  var pending = {}, deliveries = new Map();
  function settle(id, result) {
    var order = pending[id]; delete pending[id];
    if (order) { clearTimeout(order.timer); order.resolve(result); }
  }
  function refresh() { if (window.bpIapBridgeReady) window.bpIapBridgeReady(); }
  function init() {
    var CP = window.CdvPurchase;
    if (!CP || !CP.store) return false;
    var store = CP.store, GP = CP.Platform.GOOGLE_PLAY;
    store.register(consumables.map(id => ({id, type:CP.ProductType.CONSUMABLE, platform:GP}))
      .concat(permanent.map(id => ({id, type:CP.ProductType.NON_CONSUMABLE, platform:GP}))));
    function deliver(tx) {
      if (tx.isPending || tx.state !== CP.TransactionState.APPROVED) return Promise.resolve(false);
      var token = (tx.nativePurchase && tx.nativePurchase.purchaseToken) || tx.purchaseId;
      if (!token || !tx.products || !tx.products.length) return Promise.resolve(false);
      if (deliveries.has(token)) return deliveries.get(token);
      var job = Promise.resolve().then(async function () {
        if (typeof window.bpIapDeliver !== "function") return false;
        var granted = true;
        for (var p of tx.products) {
          var ok = await window.bpIapDeliver(p.id, token);
          granted = granted && ok;
        }
        if (!granted) {
          tx.products.forEach(p => settle(p.id,{ok:false,reason:"verification"}));
          return false;
        }
        // Store.finish() in plugin 13.17.2 starts native work without awaiting it.
        // Await the public adapter so failed consumption remains recoverable.
        var adapter = store.getAdapter(GP);
        var finishError;
        try { finishError = adapter ? await adapter.finish(tx) : {code:"unavailable"}; }
        catch (_) { finishError = {code:"unavailable"}; }
        tx.products.forEach(p => settle(p.id,finishError ? {ok:false,reason:"finishing"} : {ok:true}));
        refresh();
        return !finishError;
      }).catch(function () { tx.products.forEach(p => settle(p.id,{ok:false,reason:"verification"})); return false; })
        .finally(function () { deliveries.delete(token); });
      deliveries.set(token, job); return job;
    }
    store.when().approved(deliver);
    // The store reports unfinished purchases once, often before the game has reached
    // its server. The game calls this when it is connected, so a paid item still arrives.
    window.bpIapRetry = function () {
      store.localReceipts.filter(r => r.platform === GP).flatMap(r => r.transactions)
        .filter(tx => tx.state === CP.TransactionState.APPROVED).forEach(deliver);
    };
    store.when().pending(function(tx) { (tx.products || []).forEach(p => settle(p.id,{ok:false,reason:"pending"})); });
    store.when().productUpdated(refresh);
    store.when().receiptUpdated(refresh);
    store.when().finished(refresh);
    store.error(function(err) {
      var reason = err.code === CP.ErrorCode.PAYMENT_CANCELLED ? "cancelled" : "failed";
      if (err.productId) settle(err.productId,{ok:false,reason});
      else Object.keys(pending).forEach(id => settle(id,{ok:false,reason}));
    });
    store.initialize([GP]).then(function (errors) {
      if (errors && errors.length) return;
      window.BPIapBridge = {
        getProducts: function(ids) {
          return Promise.resolve(ids.map(function(id) {
            var p=store.get(id,GP), offer=p && p.getOffer();
            return p ? {id, price:p.pricing && p.pricing.price, available:!!offer && !!p.canPurchase, owned:permanent.includes(id) && !!p.owned} : null;
          }).filter(Boolean));
        },
        order: function(id) {
          if (pending[id]) return Promise.resolve({ok:false,reason:"pending"});
          var p=store.get(id,GP),offer=p && p.getOffer();
          if (!p || !p.canPurchase || !offer) return Promise.resolve({ok:false,reason:"unavailable"});
          return new Promise(function(resolve) {
            pending[id]={resolve, timer:setTimeout(() => settle(id,{ok:false,reason:"pending"}),90000)};
            Promise.resolve().then(() => offer.order()).then(function(err) {
              if(err) settle(id,{ok:false,reason:err.code===CP.ErrorCode.PAYMENT_CANCELLED?"cancelled":"failed"});
            },() => settle(id,{ok:false,reason:"failed"}));
          });
        },
        restore: async function() {
          var err=await store.restorePurchases();
          if(err) throw new Error("Restore failed");
          var results=await Promise.all(store.localReceipts.filter(r=>r.platform===GP)
            .flatMap(r=>r.transactions).filter(tx=>tx.state===CP.TransactionState.APPROVED).map(deliver));
          refresh();
          return {ok:results.every(Boolean), found:results.length};
        }
      };
      refresh();
    }).catch(function() {});
    return true;
  }
  var tries=0;var timer=setInterval(function(){if(init() || ++tries>75)clearInterval(timer);},200);
})();
