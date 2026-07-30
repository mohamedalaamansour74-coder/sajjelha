/* ==========================================================================
   سجلها (Sejelha) - Application Master Logic
   Phone-Based Firebase Authentication & Multi-tenant Firestore Data Isolation
   ========================================================================== */

// Web Firebase Production Configuration (Client Web SDK Config)
const firebaseConfig = {
  apiKey: "AIzaSyB5QX-CZwNZZHhP4FPsbkp-cGTT0S-yQDM",
  authDomain: "kanash-20ad0.firebaseapp.com",
  projectId: "kanash-20ad0",
  storageBucket: "kanash-20ad0.firebasestorage.app",
  messagingSenderId: "206295784192",
  appId: "1:206295784192:web:889a3d8987ce49958c71e5",
  measurementId: "G-4HFCE0NQJW"
};

// Initialize Firebase SDK
if (typeof firebase !== 'undefined' && !firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

// Global Firebase References
let auth = null;
let db = null;
let customersColl = null;
let transactionsColl = null;
let currentUser = null;

// Application State
let authMode = 'login'; // 'login' | 'register'
let customersList = [];
let activeCustomer = null;
let activeTransactions = [];
let localTransactionsList = [];
let isPrivacyHide = false;
let searchQuery = '';
let unsubscribeTransactions = null;
let unsubscribeCustomers = null;

// DOM Cache Elements
let authScreen, homeScreen, customerDetailScreen, currentStoreName;
let tabLoginBtn, tabRegisterBtn, authForm, storeNameGroup, authStoreName, authPhone, authPassword, authSubmitBtn;
let totalGotAmountEl, totalGaveAmountEl, customerCountValEl, searchInput, customersListContainer, eyeIcon, syncStatusText;
let addCustomerModal, addCustomerForm, newCustomerNameInput, newCustomerPhoneInput;
let detailCustomerName, detailCustomerPhone, detailNetLabel, detailNetAmount, transactionsListContainer;
let addTransactionModal, addTransactionForm, transactionModalTitle, txTypeInput, txAmountInput, txNotesInput, toastContainer;

// Helper: Convert Phone Number to Synthetic Internal Email for Firebase Auth
function formatPhoneToEmail(phone) {
  const clean = String(phone).replace(/[^0-9a-zA-Z]/g, '');
  return `${clean}@sejelha.app`;
}

// ==========================================
// LocalStorage Persistence Helpers
// ==========================================

function loadLocalState() {
  try {
    const savedCust = localStorage.getItem('sejelha_customers');
    if (savedCust) customersList = JSON.parse(savedCust);
    const savedTx = localStorage.getItem('sejelha_transactions');
    if (savedTx) localTransactionsList = JSON.parse(savedTx);
  } catch (e) {
    console.warn("LocalStorage load error: ", e);
  }
}

function saveLocalState() {
  try {
    localStorage.setItem('sejelha_customers', JSON.stringify(customersList));
    localStorage.setItem('sejelha_transactions', JSON.stringify(localTransactionsList));
  } catch (e) {
    console.warn("LocalStorage save error: ", e);
  }
}

// ==========================================
// Window Auth & UI Event Handlers
// ==========================================

window.switchAuthMode = function(mode) {
  authMode = mode;
  if (tabLoginBtn && tabRegisterBtn && storeNameGroup && authSubmitBtn) {
    if (mode === 'register') {
      tabLoginBtn.classList.remove('active');
      tabRegisterBtn.classList.add('active');
      storeNameGroup.style.display = 'block';
      authSubmitBtn.textContent = 'إنشاء حساب جديد';
    } else {
      tabRegisterBtn.classList.remove('active');
      tabLoginBtn.classList.add('active');
      storeNameGroup.style.display = 'none';
      authSubmitBtn.textContent = 'دخول الحساب';
    }
  }
};

window.signInQuickly = function() {
  if (auth) {
    auth.signInAnonymously().then(() => {
      showToast("تم الدخول السريع بنجاح (مُزامن)", "success");
    }).catch((err) => {
      console.warn("Anonymous Auth error, running local session: ", err);
      setupLocalUserSession("متجر سجلها (Offline)", "01000000000");
    });
  } else {
    setupLocalUserSession("متجر سجلها (Offline)", "01000000000");
  }
};

function setupLocalUserSession(storeTitle, phoneVal) {
  currentUser = { uid: 'local_user_' + Date.now(), displayName: storeTitle, photoURL: phoneVal };
  if (currentStoreName) currentStoreName.textContent = storeTitle;
  if (syncStatusText) syncStatusText.textContent = "وضع الحفظ المحلي";
  
  if (authScreen) authScreen.classList.remove('active');
  if (homeScreen) homeScreen.classList.add('active');

  loadLocalState();
  renderHomeScreen();
  showToast(`أهلاً بك في ${storeTitle}`, "success");
}

window.signOutUser = function() {
  if (auth && auth.currentUser) {
    auth.signOut().then(() => {
      showToast("تم تسجيل الخروج بنجاح.", "info");
    });
  } else {
    currentUser = null;
    if (homeScreen) homeScreen.classList.remove('active');
    if (customerDetailScreen) customerDetailScreen.classList.remove('active');
    if (authScreen) authScreen.classList.add('active');
    showToast("تم الخروج من الجلسة.", "info");
  }
};

window.openAddCustomerModal = function() {
  if (addCustomerForm) addCustomerForm.reset();
  if (addCustomerModal) addCustomerModal.classList.add('active');
  if (newCustomerNameInput) newCustomerNameInput.focus();
};

window.closeAddCustomerModal = function() {
  if (addCustomerModal) addCustomerModal.classList.remove('active');
};

window.openTransactionModal = function(type) {
  if (!activeCustomer) {
    showToast("يرجى اختيار عميل أولاً.", "error");
    return;
  }

  if (addTransactionForm) addTransactionForm.reset();
  if (txTypeInput) txTypeInput.value = type;

  if (transactionModalTitle) {
    if (type === 'got') {
      transactionModalTitle.textContent = `استلام مبلغ من (${activeCustomer.name}) - أخذت`;
      transactionModalTitle.style.color = "var(--got-color)";
    } else {
      transactionModalTitle.textContent = `إعطاء دين لـ (${activeCustomer.name}) - أعطيت`;
      transactionModalTitle.style.color = "var(--gave-color)";
    }
  }

  if (addTransactionModal) addTransactionModal.classList.add('active');
  if (txAmountInput) txAmountInput.focus();
};

window.closeTxModal = function() {
  if (addTransactionModal) addTransactionModal.classList.remove('active');
};

window.navigateToHome = function() {
  if (customerDetailScreen) customerDetailScreen.classList.remove('active');
  if (homeScreen) homeScreen.classList.add('active');
  activeCustomer = null;

  if (unsubscribeTransactions) {
    unsubscribeTransactions();
    unsubscribeTransactions = null;
  }
};

window.togglePrivacyMode = function() {
  isPrivacyHide = !isPrivacyHide;
  if (eyeIcon) {
    eyeIcon.className = isPrivacyHide ? "fa-solid fa-eye-slash" : "fa-solid fa-eye";
  }
  showToast(isPrivacyHide ? "تم إخفاء المبالغ المالية للحفاظ على الخصوصية." : "تم إظهار المبالغ المالية.", "info");
  renderHomeScreen();
  if (activeCustomer) renderCustomerDetailHeader();
  if (activeTransactions.length) renderTransactionsList();
};

window.switchTab = function(tabName) {
  document.querySelectorAll('.nav-tab').forEach((tab) => tab.classList.remove('active'));
  const activeTab = document.getElementById('nav' + tabName.charAt(0).toUpperCase() + tabName.slice(1));
  if (activeTab) activeTab.classList.add('active');

  if (tabName !== 'debts') {
    showToast(`قسم ${tabName === 'cash' ? 'دفتر النقدية' : 'المزيد'} سيتاح في التحديث القادم.`, "info");
  }
};

window.openCustomerDetail = function(customerId) {
  const cust = customersList.find((c) => c.id === customerId);
  if (!cust) return;

  activeCustomer = cust;
  renderCustomerDetailHeader();

  if (homeScreen) homeScreen.classList.remove('active');
  if (customerDetailScreen) customerDetailScreen.classList.add('active');

  if (customerId.startsWith('local_')) {
    activeTransactions = localTransactionsList.filter((tx) => tx.customerId === customerId);
    renderTransactionsList();
  } else {
    subscribeToCustomerTransactions(customerId);
  }
};

window.callCustomer = function() {
  if (activeCustomer && activeCustomer.phone) {
    window.location.href = `tel:${activeCustomer.phone}`;
  } else {
    showToast("لا يوجد رقم هاتف مسجل لهذا العميل.", "error");
  }
};

window.whatsappCustomer = function() {
  if (activeCustomer && activeCustomer.phone) {
    const cleanPhone = activeCustomer.phone.replace(/[^0-9]/g, '');
    const msg = encodeURIComponent(`مرحباً ${activeCustomer.name}، تذكير بخصوص حسابك في سجلها.`);
    window.open(`https://wa.me/${cleanPhone}?text=${msg}`, '_blank');
  } else {
    showToast("لا يوجد رقم هاتف مسجل لهذا العميل.", "error");
  }
};

window.shareCustomer = function() {
  if (!activeCustomer) return;
  const bal = Number(activeCustomer.netBalance) || 0;
  const statusText = bal > 0 ? `لك عنده: ${formatCurrency(bal)}` : bal < 0 ? `له عندك: ${formatCurrency(Math.abs(bal))}` : `الحساب متعادل`;
  const textToShare = `كشف حساب سجلها: ${activeCustomer.name}\n${statusText}`;

  if (navigator.share) {
    navigator.share({ title: 'سجلها', text: textToShare });
  } else {
    navigator.clipboard.writeText(textToShare);
    showToast("تم نسخ كشف الحساب للحافظة بنجاح.", "success");
  }
};

window.showActionNotice = function(msg) {
  showToast(msg, "info");
};

window.promptDeleteTx = function(txId) {
  if (!confirm("هل أنت تأكد من رغبتك في حذف هذه المعاملة؟")) return;

  if (txId.startsWith('local_')) {
    localTransactionsList = localTransactionsList.filter((tx) => tx.id !== txId);
    activeTransactions = activeTransactions.filter((tx) => tx.id !== txId);
    recalculateLocalCustomerBalance(activeCustomer.id);
    saveLocalState();
    renderCustomerDetailHeader();
    renderTransactionsList();
    renderHomeScreen();
    showToast("تم حذف المعاملة بنجاح.", "success");
    return;
  }

  if (transactionsColl) {
    transactionsColl.doc(txId).delete().then(() => {
      showToast("تم حذف المعاملة بنجاح.", "success");
    }).catch((err) => {
      console.error('Firebase Error:', err);
      const errMsg = err.code ? `[${err.code}] ${err.message}` : (err.message || String(err));
      showToast(`فشل الحذف: ${errMsg}`, "error");
    });
  }
};

// ==========================================
// Initialization & Cache DOM
// ==========================================

function initApp() {
  cacheDOMElements();
  loadLocalState();
  initFirebase();
  setupFormListeners();
}

function cacheDOMElements() {
  authScreen = document.getElementById('authScreen');
  homeScreen = document.getElementById('homeScreen');
  customerDetailScreen = document.getElementById('customerDetailScreen');
  currentStoreName = document.getElementById('currentStoreName');

  tabLoginBtn = document.getElementById('tabLoginBtn');
  tabRegisterBtn = document.getElementById('tabRegisterBtn');
  authForm = document.getElementById('authForm');
  storeNameGroup = document.getElementById('storeNameGroup');
  authStoreName = document.getElementById('authStoreName');
  authPhone = document.getElementById('authPhone');
  authPassword = document.getElementById('authPassword');
  authSubmitBtn = document.getElementById('authSubmitBtn');

  totalGotAmountEl = document.getElementById('totalGotAmount');
  totalGaveAmountEl = document.getElementById('totalGaveAmount');
  customerCountValEl = document.getElementById('customerCountVal');
  searchInput = document.getElementById('searchInput');
  customersListContainer = document.getElementById('customersListContainer');
  eyeIcon = document.getElementById('eyeIcon');
  syncStatusText = document.getElementById('syncStatusText');

  addCustomerModal = document.getElementById('addCustomerModal');
  addCustomerForm = document.getElementById('addCustomerForm');
  newCustomerNameInput = document.getElementById('newCustomerName');
  newCustomerPhoneInput = document.getElementById('newCustomerPhone');

  detailCustomerName = document.getElementById('detailCustomerName');
  detailCustomerPhone = document.getElementById('detailCustomerPhone');
  detailNetLabel = document.getElementById('detailNetLabel');
  detailNetAmount = document.getElementById('detailNetAmount');
  transactionsListContainer = document.getElementById('transactionsListContainer');

  addTransactionModal = document.getElementById('addTransactionModal');
  addTransactionForm = document.getElementById('addTransactionForm');
  transactionModalTitle = document.getElementById('transactionModalTitle');
  txTypeInput = document.getElementById('txType');
  txAmountInput = document.getElementById('txAmount');
  txNotesInput = document.getElementById('txNotes');

  toastContainer = document.getElementById('toastContainer');

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value.trim();
      renderHomeScreen();
    });
  }
}

// Initialize Firebase & Auth
function initFirebase() {
  if (typeof firebase !== 'undefined') {
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(firebaseConfig);
      }
      auth = firebase.auth();
      db = firebase.firestore();
      customersColl = db.collection('customers');
      transactionsColl = db.collection('transactions');

      if (syncStatusText) syncStatusText.textContent = "مُزامن (Firebase Live)";

      // Setup Auth state listener
      auth.onAuthStateChanged((user) => {
        if (user) {
          currentUser = user;
          const storeTitle = user.displayName || (user.photoURL ? `محل ${user.photoURL}` : 'سجلها المحل');
          if (currentStoreName) currentStoreName.textContent = storeTitle;

          if (authScreen) authScreen.classList.remove('active');
          if (homeScreen) homeScreen.classList.add('active');

          subscribeToCustomers();
        } else {
          currentUser = null;
          if (homeScreen) homeScreen.classList.remove('active');
          if (customerDetailScreen) customerDetailScreen.classList.remove('active');
          if (authScreen) authScreen.classList.add('active');
        }
      });

    } catch (err) {
      console.error('Firebase Init Error:', err);
      if (syncStatusText) syncStatusText.textContent = "وضع الحفظ المحلي";
    }
  } else {
    console.warn("Firebase SDK scripts not loaded yet. Running Local Mode.");
    if (syncStatusText) syncStatusText.textContent = "وضع الحفظ المحلي";
  }
}

// ==========================================
// Firestore Realtime Subscriptions (Multi-tenant)
// ==========================================

function subscribeToCustomers() {
  if (!customersColl || !currentUser) return;

  if (unsubscribeCustomers) unsubscribeCustomers();

  unsubscribeCustomers = customersColl
    .where('userId', '==', currentUser.uid)
    .orderBy('createdAt', 'desc')
    .onSnapshot((snapshot) => {
      const remoteCustomers = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      const localOnly = customersList.filter((c) => c.id.startsWith('local_'));
      customersList = [...remoteCustomers, ...localOnly];

      if (activeCustomer) {
        const updated = customersList.find((c) => c.id === activeCustomer.id);
        if (updated) {
          activeCustomer = updated;
          renderCustomerDetailHeader();
        }
      }

      saveLocalState();
      renderHomeScreen();
    }, (err) => {
      console.error('Firebase Customer Query Error:', err);
      renderHomeScreen();
    });
}

function subscribeToCustomerTransactions(customerId) {
  if (!transactionsColl || !currentUser) return;

  if (unsubscribeTransactions) {
    unsubscribeTransactions();
  }

  unsubscribeTransactions = transactionsColl
    .where('userId', '==', currentUser.uid)
    .where('customerId', '==', customerId)
    .orderBy('createdAt', 'desc')
    .onSnapshot((snapshot) => {
      activeTransactions = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      recalculateCustomerBalance(customerId, activeTransactions);
      renderTransactionsList();
    }, (err) => {
      console.error('Firebase Transactions Query Error:', err);
    });
}

function recalculateCustomerBalance(customerId, txList) {
  if (!customersColl) return;

  let netBalance = 0;
  txList.forEach((tx) => {
    const amt = Number(tx.amount) || 0;
    if (tx.type === 'got') {
      netBalance += amt;
    } else if (tx.type === 'gave') {
      netBalance -= amt;
    }
  });

  customersColl.doc(customerId).update({
    netBalance: netBalance,
    lastTransactionAt: firebase.firestore.FieldValue.serverTimestamp()
  }).catch((err) => {
    console.error('Firebase Balance Update Error:', err);
  });
}

// ==========================================
// Form Submission Handlers (Auth & Data)
// ==========================================

function setupFormListeners() {
  // Auth Form Submit (Phone Number + Password)
  if (authForm) {
    authForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const rawPhone = authPhone ? authPhone.value.trim() : '';
      const password = authPassword ? authPassword.value.trim() : '';
      const storeName = authStoreName ? authStoreName.value.trim() : 'سجلها المحل';

      if (!rawPhone || !password) {
        showToast("يرجى إدخال رقم الهاتف وكلمة السر.", "error");
        return;
      }

      const syntheticEmail = formatPhoneToEmail(rawPhone);

      if (!auth) {
        setupLocalUserSession(storeName || rawPhone, rawPhone);
        return;
      }

      if (authMode === 'register') {
        auth.createUserWithEmailAndPassword(syntheticEmail, password).then((cred) => {
          if (cred.user) {
            cred.user.updateProfile({ 
              displayName: storeName || rawPhone,
              photoURL: rawPhone 
            });
          }
          showToast(`مرحباً بك! تم إنشاء حساب برقم "${rawPhone}" بنجاح`, "success");
        }).catch((err) => {
          console.error('Register Error:', err);
          showToast(`فشل إنشاء الحساب: ${err.message}`, "error");
        });
      } else {
        auth.signInWithEmailAndPassword(syntheticEmail, password).then(() => {
          showToast("تم تسجيل الدخول بنجاح", "success");
        }).catch((err) => {
          console.error('Login Error:', err);
          showToast(`فشل الدخول: ${err.message}`, "error");
        });
      }
    });
  }

  // Add Customer Form Submit
  if (addCustomerForm) {
    addCustomerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = newCustomerNameInput ? newCustomerNameInput.value.trim() : '';
      const phone = newCustomerPhoneInput ? newCustomerPhoneInput.value.trim() : '';

      if (!name) {
        showToast("يرجى إدخال اسم العميل.", "error");
        return;
      }

      const uid = currentUser ? currentUser.uid : 'local_uid';

      if (customersColl && currentUser && !currentUser.uid.startsWith('local_')) {
        try {
          await customersColl.add({
            userId: uid,
            name: name,
            phone: phone,
            netBalance: 0,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            lastTransactionAt: firebase.firestore.FieldValue.serverTimestamp()
          });

          showToast(`تم إضافة العميل "${name}" بنجاح`, "success");
          window.closeAddCustomerModal();
        } catch (err) {
          console.error('Firebase Add Customer Error:', err);
          const errMsg = err.code ? `[${err.code}] ${err.message}` : (err.message || String(err));
          showToast(`خطأ الخادم: ${errMsg}`, "error");

          addLocalCustomer(name, phone);
          showToast(`تم الحفظ محلياً: إضافة "${name}"`, "info");
          window.closeAddCustomerModal();
        }
      } else {
        addLocalCustomer(name, phone);
        showToast(`تم إضافة العميل "${name}" محلياً`, "success");
        window.closeAddCustomerModal();
      }
    });
  }

  // Add Transaction Form Submit
  if (addTransactionForm) {
    addTransactionForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeCustomer) return;

      const amount = parseFloat(txAmountInput.value);
      const type = txTypeInput.value;
      const notes = txNotesInput.value.trim();

      if (isNaN(amount) || amount <= 0) {
        showToast("يرجى إدخال مبلغ صحيح أكبر من الصفر.", "error");
        return;
      }

      const uid = currentUser ? currentUser.uid : 'local_uid';

      if (transactionsColl && currentUser && !activeCustomer.id.startsWith('local_')) {
        try {
          await transactionsColl.add({
            userId: uid,
            customerId: activeCustomer.id,
            amount: amount,
            type: type,
            notes: notes,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });

          showToast(`تم تسجيل المعاملة (${type === 'got' ? 'أخذت' : 'أعطيت'}) بنجاح`, "success");
          window.closeTxModal();
        } catch (err) {
          console.error('Firebase Add Tx Error:', err);
          const errMsg = err.code ? `[${err.code}] ${err.message}` : (err.message || String(err));
          showToast(`خطأ الخادم: ${errMsg}`, "error");

          addLocalTransaction(amount, type, notes);
          window.closeTxModal();
        }
      } else {
        addLocalTransaction(amount, type, notes);
        window.closeTxModal();
      }
    });
  }
}

function addLocalCustomer(name, phone) {
  const localDoc = {
    id: 'local_' + Date.now(),
    name: name,
    phone: phone,
    netBalance: 0,
    createdAt: new Date().toISOString(),
    lastTransactionAt: new Date().toISOString()
  };
  customersList.unshift(localDoc);
  saveLocalState();
  renderHomeScreen();
}

function addLocalTransaction(amount, type, notes) {
  const localTx = {
    id: 'local_tx_' + Date.now(),
    customerId: activeCustomer.id,
    amount: amount,
    type: type,
    notes: notes,
    createdAt: new Date().toISOString()
  };

  localTransactionsList.unshift(localTx);
  activeTransactions.unshift(localTx);

  recalculateLocalCustomerBalance(activeCustomer.id);
  saveLocalState();

  renderCustomerDetailHeader();
  renderTransactionsList();
  renderHomeScreen();

  showToast(`تم تسجيل المعاملة (${type === 'got' ? 'أخذت' : 'أعطيت'}) محلياً`, "success");
}

function recalculateLocalCustomerBalance(customerId) {
  const cust = customersList.find((c) => c.id === customerId);
  if (!cust) return;

  const custTxs = localTransactionsList.filter((tx) => tx.customerId === customerId);
  let netBalance = 0;

  custTxs.forEach((tx) => {
    const amt = Number(tx.amount) || 0;
    if (tx.type === 'got') {
      netBalance += amt;
    } else if (tx.type === 'gave') {
      netBalance -= amt;
    }
  });

  cust.netBalance = netBalance;
  cust.lastTransactionAt = new Date().toISOString();
}

// ==========================================
// Rendering Helpers
// ==========================================

function renderHomeScreen() {
  let totalGot = 0;
  let totalGave = 0;

  const filtered = customersList.filter((c) => {
    const q = searchQuery.toLowerCase();
    const matchName = c.name && c.name.toLowerCase().includes(q);
    const matchPhone = c.phone && c.phone.includes(q);
    return matchName || matchPhone;
  });

  customersList.forEach((c) => {
    const bal = Number(c.netBalance) || 0;
    if (bal > 0) {
      totalGot += bal;
    } else if (bal < 0) {
      totalGave += Math.abs(bal);
    }
  });

  if (customerCountValEl) customerCountValEl.textContent = customersList.length;

  if (totalGotAmountEl && totalGaveAmountEl) {
    if (isPrivacyHide) {
      totalGotAmountEl.textContent = '*** د.م';
      totalGaveAmountEl.textContent = '*** د.م';
    } else {
      totalGotAmountEl.textContent = formatCurrency(totalGot);
      totalGaveAmountEl.textContent = formatCurrency(totalGave);
    }
  }

  if (!customersListContainer) return;

  if (filtered.length === 0) {
    customersListContainer.innerHTML = `
      <div class="empty-box">
        <i class="fa-solid fa-users"></i>
        <p>لا يوجد عملاء مضافون حالياً. انقر على "+ إضافة عميل" لإضافة أول عميل.</p>
      </div>
    `;
    return;
  }

  customersListContainer.innerHTML = filtered.map((cust) => {
    const bal = Number(cust.netBalance) || 0;
    const initialLetter = cust.name ? cust.name.trim().charAt(0).toUpperCase() : '?';
    const formattedTime = cust.lastTransactionAt ? formatDate(cust.lastTransactionAt) : 'جديد';

    let balClass = 'is-zero';
    let tagClass = 'tag-zero';
    let tagText = 'متعادل';
    let displayAmount = formatCurrency(0);

    if (bal > 0) {
      balClass = 'is-got';
      tagClass = 'tag-got';
      tagText = 'لك (أخذت)';
      displayAmount = formatCurrency(bal);
    } else if (bal < 0) {
      balClass = 'is-gave';
      tagClass = 'tag-gave';
      tagText = 'عليك (أعطيت)';
      displayAmount = formatCurrency(Math.abs(bal));
    }

    if (isPrivacyHide) {
      displayAmount = '*** د.م';
    }

    return `
      <div class="customer-card-item" onclick="window.openCustomerDetail('${cust.id}')">
        <div class="customer-avatar-box">
          ${initialLetter}
        </div>

        <div class="customer-info">
          <div class="customer-name-text">${escapeHTML(cust.name)}</div>
          <div class="customer-time-badge">
            <i class="fa-regular fa-clock"></i> ${formattedTime}
          </div>
        </div>

        <div class="customer-balance-box">
          <div class="balance-amount ${balClass}">${displayAmount}</div>
          <span class="balance-status-tag ${tagClass}">${tagText}</span>
        </div>
      </div>
    `;
  }).join('');
}

function renderCustomerDetailHeader() {
  if (!activeCustomer) return;

  if (detailCustomerName) detailCustomerName.textContent = activeCustomer.name || 'عميل';
  if (detailCustomerPhone) detailCustomerPhone.textContent = activeCustomer.phone || 'بدون رقم هاتف';

  const bal = Number(activeCustomer.netBalance) || 0;

  if (detailNetLabel && detailNetAmount) {
    if (bal > 0) {
      detailNetLabel.textContent = "لك عنده (مبلغ مستحق لك)";
      detailNetLabel.style.color = "var(--got-color)";
      detailNetAmount.textContent = isPrivacyHide ? "*** د.م" : formatCurrency(bal);
      detailNetAmount.style.color = "var(--got-color)";
    } else if (bal < 0) {
      detailNetLabel.textContent = "له عندك (مبلغ مطلوب منك)";
      detailNetLabel.style.color = "var(--gave-color)";
      detailNetAmount.textContent = isPrivacyHide ? "*** د.م" : formatCurrency(Math.abs(bal));
      detailNetAmount.style.color = "var(--gave-color)";
    } else {
      detailNetLabel.textContent = "الحساب متعادل تماماً";
      detailNetLabel.style.color = "var(--text-secondary)";
      detailNetAmount.textContent = isPrivacyHide ? "*** د.م" : formatCurrency(0);
      detailNetAmount.style.color = "var(--text-main)";
    }
  }
}

function renderTransactionsList() {
  if (!transactionsListContainer) return;

  if (activeTransactions.length === 0) {
    transactionsListContainer.innerHTML = `
      <div class="empty-box">
        <i class="fa-solid fa-receipt"></i>
        <p>لا توجد معاملات مسجلة مع هذا العميل حتى الآن.</p>
      </div>
    `;
    return;
  }

  transactionsListContainer.innerHTML = activeTransactions.map((tx) => {
    const isGot = tx.type === 'got';
    const formattedDate = formatDate(tx.createdAt);
    const displayAmt = isPrivacyHide ? '*** د.م' : formatCurrency(tx.amount);

    return `
      <div class="transaction-card ${isGot ? 'is-got' : 'is-gave'}">
        <div class="tx-details">
          <div class="tx-notes">${tx.notes ? escapeHTML(tx.notes) : (isGot ? 'استلام مبلغ مالي (أخذت)' : 'إعطاء دين / سلفة (أعطيت)')}</div>
          <div class="tx-time">
            <i class="fa-regular fa-calendar"></i> ${formattedDate}
          </div>
        </div>

        <div class="tx-amount-col">
          <div class="tx-amount-val ${isGot ? 'is-got' : 'is-gave'}">
            ${isGot ? '+' : '-'}${displayAmt}
          </div>
          <button class="tx-delete-btn" onclick="window.promptDeleteTx('${tx.id}')" title="حذف المعاملة">
            <i class="fa-solid fa-trash-can"></i> حذف
          </button>
        </div>
      </div>
    `;
  }).join('');
}

// ==========================================
// Formatting & Toast Helpers
// ==========================================

function formatCurrency(amount) {
  const formatted = new Intl.NumberFormat('ar-MA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount || 0);
  return `${formatted} د.م`;
}

function formatDate(timestamp) {
  if (!timestamp) return 'الآن';
  let date;
  if (timestamp && timestamp.toDate) {
    date = timestamp.toDate();
  } else if (timestamp && timestamp.seconds) {
    date = new Date(timestamp.seconds * 1000);
  } else {
    date = new Date(timestamp);
  }

  return new Intl.DateTimeFormat('ar-MA', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

function escapeHTML(str) {
  if (!str) return '';
  return str.replace(/[&<>'"]/g, (tag) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[tag] || tag));
}

function showToast(message, type = 'info') {
  if (!toastContainer) return;

  const toast = document.createElement('div');
  toast.className = `toast-box toast-${type}`;

  let iconClass = 'fa-circle-info';
  if (type === 'success') iconClass = 'fa-circle-check';
  if (type === 'error') iconClass = 'fa-triangle-exclamation';

  toast.innerHTML = `
    <i class="fa-solid ${iconClass}"></i>
    <span>${escapeHTML(message)}</span>
  `;

  toastContainer.appendChild(toast);

  setTimeout(() => {
    if (toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
  }, 3600);
}

// Initialize App on DOM Ready
document.addEventListener('DOMContentLoaded', initApp);
