// Offline-safe mirror of the seeded content in backend/mysql.sql.
// The API is the source of truth; this only keeps the landing page usable
// while the content service is starting or temporarily unavailable.

export const fallbackLanding = {
  page: {
    id: 1,
    slug: 'home',
    title: 'DocVault',
    meta_title: 'DocVault - Secure document vault',
    meta_description:
      'Store, organize, share, and track important documents securely.',
    status: 'published',
    published_at: null,
    updated_at: null,
  },
  blocks: {
    brand: {
      name: 'DocVault',
    },
    header: {
      signin_label: 'Sign in',
      signin_url: '/login',
      cta_label: 'Start your vault',
      cta_url: '/signup',
    },
    hero: {
      eyebrow: 'Private document vault',
      title: 'Every document, *filed*, found, and never expired.',
      description: 'One calm, secure place for the documents that keep life moving.',
      primary_cta: 'Start your vault',
      primary_cta_url: '/signup',
      secondary_cta: 'See how it works',
      secondary_cta_url: '#how',
      trust: 'AES-256 at rest · TLS 1.3 · Mumbai region',
    },
    hero_visual: {
      passport: {
        topline: 'REPUBLIC OF INDIA · PASSPORT',
        title: 'PASSPORT',
        fields: [
          { label: 'SURNAME', value: 'MALHOTRA' },
          { label: 'GIVEN NAME', value: 'ANANYA' },
          { label: 'PASSPORT NO.', value: 'P 7392046' },
          { label: 'DATE OF EXPIRY', value: '02 AUG 2031' },
        ],
        highlights: [
          { value: 'MALHOTRA' },
          { value: 'P7392046' },
          { value: '02 AUG 2031' },
        ],
        stamp: 'VERIFIED',
      },
      extracted: {
        icon: 'Sparkles',
        title: 'Extracted fields',
        note: 'Preview only — OCR is coming soon',
        rows: [
          { label: 'SURNAME', value: 'Malhotra', confidence: '99%' },
          { label: 'PASSPORT NO.', value: 'P7392046', confidence: '98%' },
          { label: 'DATE OF EXPIRY', value: '02 Aug 2031', confidence: '99%' },
          { label: 'PLACE OF ISSUE', value: 'New Delhi', confidence: '96%' },
        ],
        cta: 'Confirm and file',
      },
    },
    proof_points: [
      { value: '47', label: 'documents normally filed in five folders' },
      { value: '14', label: 'days of expiry coverage in a calm queue' },
      { value: '100%', label: 'of uploads encrypted at rest' },
      { value: '1-click', label: 'revoke for every access code and share link' },
    ],
    steps_header: {
      eyebrow: 'How it works',
      title: 'From a phone photo to a filed record in\nfour steps.',
    },
    steps: [
      { number: '01', icon: 'UploadCloud', title: 'Upload', description: 'Drag in PDFs or photos. Files are encrypted before they are stored.' },
      { number: '02', icon: 'ScanText', title: 'Scan and extract', description: 'Automatic field extraction is on the way — files are already encrypted and filed today.', badge: 'Coming soon' },
      { number: '03', icon: 'FolderOpen', title: 'Organize', description: 'Use categories, search and versions to keep every copy in order.' },
      { number: '04', icon: 'Share2', title: 'Remember and share', description: 'Get expiry reminders and send controlled, revocable links.' },
    ],
    categories_header: {
      eyebrow: 'Made for real paperwork',
      title: 'One vault for every folder\nin your life.',
      description:
        'Start with the categories that match your life. Every document is tagged, searchable by the text inside it, and has its own reminder schedule.',
      count_suffix: 'documents',
      link_label: 'Open category',
    },
    document_categories: [
      { name: 'Identity', icon: 'Home', copy: 'Aadhaar, PAN, passport, driving licence', count: 12, url: '/app/documents/identity' },
      { name: 'Education', icon: 'GraduationCap', copy: 'Marksheets, degree, enrolment letters', count: 8, url: '/app/documents/education' },
      { name: 'Finance', icon: 'Wallet', copy: 'Bank statements, policies, tax records', count: 15, url: '/app/documents/finance' },
      { name: 'Property', icon: 'Building2', copy: 'Rental agreements, deeds, utility bills', count: 5, url: '/app/documents/property' },
      { name: 'Medical', icon: 'HeartPulse', copy: 'Prescriptions, reports, health insurance', count: 7, url: '/app/documents/medical' },
      { name: 'Vehicle', icon: 'Car', copy: 'Insurance, PUC, registration and service records', count: 4, url: '/app/documents' },
    ],
    features_header: {
      eyebrow: 'Everything in the vault',
      title: 'Built for the documents that cannot go\nmissing.',
    },
    security_header: {
      eyebrow: 'Security & privacy',
      title: 'Your paperwork stays yours.',
      description:
        'Documents are encrypted before they leave your device. Access codes expire on their own, and every view is recorded in an audit trail you can export whenever you need it.',
    },
    security: [
      { title: 'Encryption at rest', description: 'Files are encrypted before being written to object storage.' },
      { title: 'Encrypted downloads', description: 'Files are decrypted only for an owner or a valid share link.' },
      { title: 'Controlled sharing', description: 'Links support passwords, access limits and expiry.' },
    ],
    security_access: {
      icon: 'Lock',
      document_title: 'Passport — Ananya Malhotra',
      shared_with: 'Shared with Rohan Malhotra',
      badge: 'View only',
      code: 'K7XQ92MD4P',
      expires: 'Expires in 22 hours',
      views: '3 of 10 views used',
      progress: 30,
      controls: [
        { icon: 'KeyRound', label: 'Password required', value: 'On' },
        { icon: 'Lock', label: 'Download blocked', value: 'On' },
        { icon: 'History', label: 'Audit entry', value: 'Recorded' },
      ],
      revoke_label: 'Revoke access',
    },
    trusted: {
      eyebrow: 'For families and small teams',
      title: 'Share the vault,\nnot the password.',
      description:
        'Give one person a document, not your account. Every share is scoped, timed and revocable — whether it goes to a family member or a colleague.',
      cards: [
        {
          icon: 'Users',
          title: 'Family paperwork',
          description:
            'Send an insurance policy to a parent or a rental agreement to a landlord without making them sign up.',
          points: [
            'No account needed for recipients',
            'View-only by default',
            'Links expire on their own',
          ],
        },
        {
          icon: 'UserCheck',
          title: 'Working teams',
          description:
            'Owners, admins, editors and viewers with approvals before anything leaves the workspace.',
          points: [
            'Roles and per-document permissions',
            'Approvals before external sharing',
            'Audit log export for compliance',
          ],
        },
      ],
    },
    pricing: {
      eyebrow: 'Simple plans',
      title: 'Start free. Upgrade when the vault fills up.',
      description:
        'Every plan includes encrypted storage, expiry reminders and revocable sharing.',
      monthly_suffix: '/ month',
      yearly_suffix: 'billed yearly',
      no_card_note: 'No card required',
      free_label: 'Free',
      custom_label: 'Custom',
      currency_symbol: '₹',
    },
    roadmap: {
      eyebrow: 'Product roadmap',
      title: 'What is live today,\nand what comes next.',
      description:
        'We only list what actually runs in the product here. Anything still in development is labelled as coming soon so you always know what to expect.',
      live_label: 'Live today',
      live_note: 'Shipped and working in your vault',
      soon_label: 'Coming soon',
      soon_note: 'In development — not available yet',
      available: [
        { title: 'Encrypted vault', description: 'AES-256 encryption before anything reaches storage, plus encrypted downloads.' },
        { title: 'Categories, search and trash', description: 'Folder-style categories, filters, soft delete and one-click restore.' },
        { title: 'Expiry reminders', description: 'Email reminders 14 days, 7 days and 1 day before a document expires.' },
        { title: 'Controlled share links', description: 'Password, expiry, view limit, download and print switches, revoke any time.' },
        { title: 'Version history', description: 'Every upload, edit and restore becomes a restorable version.' },
        { title: 'In-browser editing', description: 'Edit text, Markdown, Word and Excel files without leaving the vault.' },
      ],
      upcoming: [
        { icon: 'ScanText', title: 'OCR and field extraction', description: 'Read scanned passports, marksheets and bills, then autofill dates and identifiers.', status: 'Next release' },
        { icon: 'FileSignature', title: 'E-signatures and redaction', description: 'Sign a document in the vault and black out fields before sharing.', status: 'Planned' },
        { icon: 'Smartphone', title: 'Mobile app with scan capture', description: 'Photograph a document on your phone and file it straight into the right category.', status: 'Planned' },
      ],
    },
    faq_header: {
      eyebrow: 'Questions, answered',
      title: 'Before you file your first document.',
    },
    closing: {
      eyebrow: 'Ready when you are',
      title: 'Your documents deserve a *vault*.',
      description: 'Start free. No card required.',
      primary_cta: 'Start your vault',
      primary_cta_url: '/signup',
      secondary_cta: 'Sign in',
      secondary_cta_url: '/login',
    },
    footer: {
      copyright: '© 2026 DocVault',
    },
  },
  navigation: {
    header: [
      { id: 1, location: 'header', label: 'Features', url: '/#features', sort_order: 1, is_active: true, open_in_new_tab: false, parent_id: null },
      { id: 2, location: 'header', label: 'Security', url: '/#security', sort_order: 2, is_active: true, open_in_new_tab: false, parent_id: null },
      { id: 3, location: 'header', label: 'Pricing', url: '/#pricing', sort_order: 3, is_active: true, open_in_new_tab: false, parent_id: null },
      { id: 4, location: 'header', label: 'FAQ', url: '/#faq', sort_order: 4, is_active: true, open_in_new_tab: false, parent_id: null },
    ],
    footer: [
      { id: 5, location: 'footer', label: 'Privacy', url: '/pages/privacy', sort_order: 1, is_active: true, open_in_new_tab: false, parent_id: null },
      { id: 6, location: 'footer', label: 'Terms', url: '/pages/terms', sort_order: 2, is_active: true, open_in_new_tab: false, parent_id: null },
      { id: 7, location: 'footer', label: 'Security', url: '/#security', sort_order: 3, is_active: true, open_in_new_tab: false, parent_id: null },
      { id: 8, location: 'footer', label: 'System states', url: '/states', sort_order: 4, is_active: true, open_in_new_tab: false, parent_id: null },
    ],
  },
  features: [
    { id: 1, icon: 'UploadCloud', eyebrow: 'Capture', title: 'Upload once. Find it anywhere.', description: 'Add documents in seconds with encrypted cloud storage.', sort_order: 1, is_active: true },
    { id: 2, icon: 'FileText', eyebrow: 'Versioned', title: 'Every edit is a draft you can undo.', description: 'Each change is saved as a new version, so earlier copies stay restorable.', sort_order: 2, is_active: true },
    { id: 3, icon: 'FolderOpen', eyebrow: 'Organize', title: 'A place for every document.', description: 'Organize with categories, tags, search, and linked records.', sort_order: 3, is_active: true },
    { id: 4, icon: 'Bell', eyebrow: 'Remember', title: 'Renewals without the scramble.', description: 'Receive reminders before passports, policies, and certificates expire.', sort_order: 4, is_active: true },
    { id: 5, icon: 'ShieldCheck', eyebrow: 'Protect', title: 'Private by design.', description: 'Encrypted storage and fine-grained access keep files controlled.', sort_order: 5, is_active: true },
  ],
  faqs: [
    { id: 1, question: 'Is DocVault secure?', answer: 'DocVault uses encrypted storage, controlled sharing, audit logs, and account security features.', sort_order: 1, is_active: true },
    { id: 2, question: 'How much storage is included?', answer: 'The Free plan includes 30 GB. Paid plans provide additional storage and team features.', sort_order: 2, is_active: true },
    { id: 3, question: 'Can I share documents securely?', answer: 'Yes. Create password-protected links or access codes with expiry and view limits.', sort_order: 3, is_active: true },
    { id: 4, question: 'Does DocVault read documents?', answer: 'Not yet. OCR and automatic field extraction are in development and labelled as coming soon; today DocVault previews text-based files and lets you edit supported documents.', sort_order: 4, is_active: true },
  ],
  plans: [
    { id: 1, plan_key: 'free', name: 'Free', description: 'Secure essentials for personal documents', monthly_price: 0, yearly_price: 0, cta_label: 'Your plan', cta_url: '/signup', badge: null, features: ['30 GB encrypted storage', 'Categories and version history', '10 active share links', 'Expiry reminders by email'], sort_order: 1, is_featured: false, is_active: true },
    { id: 2, plan_key: 'plus', name: 'Plus', description: 'More space and protection for power users', monthly_price: 199, yearly_price: 1990, cta_label: 'Upgrade to Plus', cta_url: '/signup', badge: null, features: ['100 GB storage', 'Password and view-limit links', 'In-browser document editing', 'OCR when it launches'], sort_order: 2, is_featured: true, is_active: true },
    { id: 3, plan_key: 'team', name: 'Team', description: 'Shared workflows and controls for teams', monthly_price: 799, yearly_price: 7990, cta_label: 'Upgrade to Team', cta_url: '/signup', badge: null, features: ['500 GB shared storage', 'Roles and approvals', 'Audit log export', 'API keys and webhooks'], sort_order: 3, is_featured: false, is_active: true },
    { id: 4, plan_key: 'enterprise', name: 'Enterprise', description: 'Custom storage, security, and support', monthly_price: 0, yearly_price: null, cta_label: 'Contact sales', cta_url: '/signup', badge: 'CUSTOM', features: ['Custom storage', 'Unlimited members', 'Dedicated support', 'Enterprise controls'], sort_order: 4, is_featured: false, is_active: true },
  ],
}
