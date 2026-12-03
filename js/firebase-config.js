/**
 * Firebase Realtime Database Configuration (SDK v10+ Modular CDN)
 * ================================================================
 * วิธีนำค่า firebaseConfig มาใส่:
 * 1. ไปที่ https://console.firebase.google.com/ แล้วสร้างโปรเจกต์ใหม่ (หรือเลือกที่มีอยู่)
 * 2. กดไอคอนรูปเว็บ </> (Web App) เพื่อลงทะเบียนเว็บแอป แล้วตั้งชื่อแอป
 * 3. คัดลอกอ็อบเจกต์ firebaseConfig ที่ได้ มาวางแทนที่ค่าด้านล่างนี้
 * 4. ไปที่เมนู Build -> Realtime Database -> Create Database
 * 5. คัดลอก URL ของ Database (เช่น https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app)
 *    มาใส่ในช่อง databaseURL ด้านล่าง (สำคัญมาก!)
 * 6. ดูขั้นตอนการตั้งค่า Rules และ Deploy ขึ้น GitHub Pages เพิ่มเติมได้ในไฟล์ README.md
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  remove,
  push,
  onValue,
  onChildAdded,
  onDisconnect,
  runTransaction,
  serverTimestamp,
  query,
  limitToLast
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

// =========================================================================
// TODO: แทนที่ค่าใน firebaseConfig ด้านล่างด้วยค่าจาก Firebase Console ของคุณ
// =========================================================================
export const firebaseConfig = {
apiKey: "AIzaSyAe8MXqd8Tij-L8KjU4pcZFE3YSrPHibvw",
  authDomain: "poker-with-friends69.firebaseapp.com",
  databaseURL: "https://poker-with-friends69-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "poker-with-friends69",
  storageBucket: "poker-with-friends69.firebasestorage.app",
  messagingSenderId: "1031539715248",
  appId: "1:1031539715248:web:1d584f79b27b9973dd1f75"
};

/**
 * ตรวจสอบว่าผู้ใช้ได้ตั้งค่า firebaseConfig เรียบร้อยหรือยัง
 */
export function isFirebaseConfigured() {
  return (
    firebaseConfig.apiKey !== 'YOUR_API_KEY' &&
    firebaseConfig.databaseURL &&
    !firebaseConfig.databaseURL.includes('YOUR_PROJECT_ID')
  );
}

let app = null;
let db = null;

if (isFirebaseConfigured()) {
  try {
    app = initializeApp(firebaseConfig);
    db = getDatabase(app);
  } catch (err) {
    console.error('Firebase initialization error:', err);
  }
}

export {
  app,
  db,
  ref,
  set,
  get,
  update,
  remove,
  push,
  onValue,
  onChildAdded,
  onDisconnect,
  runTransaction,
  serverTimestamp,
  query,
  limitToLast
};
