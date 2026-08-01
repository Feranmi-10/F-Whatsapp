// firebase-messaging-sw.js — background push notifications handler.
// Must live at the site root so it can control the whole scope.
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyCsYhp9O6rBtEEEoK4SgfoXEdr3lH3RGgs",
  authDomain: "f-whatsapp-d5ace.firebaseapp.com",
  projectId: "f-whatsapp-d5ace",
  storageBucket: "f-whatsapp-d5ace.firebasestorage.app",
  messagingSenderId: "912130698150",
  appId: "1:912130698150:web:33cf1e7f2be120a4207d67"
});

const messaging = firebase.messaging();

// Show a notification when a push arrives while the page is closed/backgrounded.
messaging.onBackgroundMessage((payload) => {
  const n = payload.notification || {};
  self.registration.showNotification(n.title || 'F-Whatsapp', {
    body: n.body || '',
    icon: n.icon,
    tag: payload.data && payload.data.tag || 'f-whatsapp'
  });
});

// Focus the app when the notification is clicked.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: 'window' }).then(clientList => {
    for (const client of clientList) {
      if ('focus' in client) return client.focus();
    }
    if (clients.openWindow) return clients.openWindow('/');
  }));
});
