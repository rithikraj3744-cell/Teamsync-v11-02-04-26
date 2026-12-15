const {getApps,initializeApp,cert}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const {getMessaging}=require('firebase-admin/messaging');
function app(credentials){
  return getApps()[0]||initializeApp({credential:cert(credentials||JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))});
}
module.exports={app,auth:()=>getAuth(app()),firestore:()=>getFirestore(app()),messaging:()=>getMessaging(app())};