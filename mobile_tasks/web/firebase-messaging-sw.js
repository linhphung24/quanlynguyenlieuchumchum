// Service worker nhận thông báo đẩy FCM cho bản web (/app/).
// Thư viện Firebase luôn đăng ký tệp này ở GỐC tên miền (/firebase-messaging-sw.js) → server Next phục vụ
// cả /app/firebase-messaging-sw.js lẫn /firebase-messaging-sw.js (xem deploy_to_vps.ps1 → public/).
// Thông báo có `notification` → thư viện tự hiện; bấm → mở link `webpush.fcm_options.link` server gửi kèm.
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyBPYNnv6lX5LhG23Yp72huONBBuWB5RAO4',
  appId: '1:1065599082017:web:c2dbaf660a9bb871d48d60',
  messagingSenderId: '1065599082017',
  projectId: 'chumchum-app',
  authDomain: 'chumchum-app.firebaseapp.com',
  storageBucket: 'chumchum-app.firebasestorage.app',
});

firebase.messaging();
