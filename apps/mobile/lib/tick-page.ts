/**
 * One soft click, made in the browser's own audio engine. The installed app has no
 * sound module, and adding one needs a new build; a web view is already in it.
 * "ambient" keeps the person's music playing and follows the phone's silent switch.
 */
export const TICK_JS = `(function(){
  var C=window.AudioContext||window.webkitAudioContext; if(!C||window.__tick) return;
  try{ if(navigator.audioSession) navigator.audioSession.type='ambient'; }catch(e){}
  var c, b;
  function ready(){
    if(c) return;
    c=new C(); var n=Math.floor(c.sampleRate*0.014); b=c.createBuffer(1,n,c.sampleRate); var d=b.getChannelData(0);
    for(var i=0;i<n;i++){ var s=i/c.sampleRate; d[i]=(Math.sin(2*Math.PI*2100*s)*0.6+Math.sin(2*Math.PI*3700*s)*0.25+(Math.random()*2-1)*0.15)*Math.exp(-s*420); }
  }
  window.__tick=function(){
    ready(); if(c.state!=='running') c.resume();
    var s=c.createBufferSource(), g=c.createGain(); s.buffer=b; g.gain.value=0.5; s.connect(g); g.connect(c.destination); s.start();
  };
})();true;`;

/** Faster than this and single clicks blur into a buzz. */
export const TICK_GAP = 32;
