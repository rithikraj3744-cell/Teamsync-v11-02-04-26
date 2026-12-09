/* Firebase displays background notification payloads automatically. */
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');
firebase.initializeApp({
  apiKey:'AIzaSyBodhMATYuMKmnioEUziKrE2_rRZFWa_fc',
  authDomain:'teamsync03-3d5fc.firebaseapp.com',
  projectId:'teamsync03-3d5fc',
  messagingSenderId:'983918066218',
  appId:'1:983918066218:web:782b641e10a70cc404e153'
});
firebase.messaging();
