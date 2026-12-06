export type UserRole = 'CUSTOMER' | 'EMPLOYEE' | 'ADMIN';

export type AccountStatus = 'ACTIVE' | 'FROZEN' | 'CLOSED' | 'PENDING_VERIFICATION';

export interface AuthUser {
  userId: number;
  username: string;
  email: string;
  fullName: string;
  phoneNumber: string;
  role: UserRole;
  twoFactorEnabled: boolean;
  status: string;
  kycVerified: boolean;
  createdAt: string;
}

export interface BankAccount {
  accountId: number;
  customerId: number;
  ownerName?: string;
  ownerEmail?: string;
  accountNumber: string;
  accountType: string;
  balanceCents: number;
  availableBalanceCents: number;
  currency: 'USD' | 'EUR' | 'GBP';
  status: AccountStatus;
  openedAt: string;
}

export interface BankTransaction {
  transactionId: number;
  senderAccountId: number | null;
  receiverAccountId: number | null;
  senderAccountNumber?: string;
  receiverAccountNumber?: string;
  amountCents: number;
  currency: string;
  transactionType: 'TRANSFER' | 'INTERNATIONAL_TRANSFER' | 'DEPOSIT' | 'WITHDRAWAL' | 'BILL_PAYMENT' | 'LOAN_DISBURSEMENT' | 'LOAN_REPAYMENT' | 'CARD_PURCHASE';
  description: string;
  referenceNumber: string;
  transactionStatus: 'COMPLETED' | 'PENDING_REVIEW' | 'REJECTED' | 'FAILED';
  fraudFlagged: boolean;
  fraudReason?: string | null;
  transactionDate: string;
}

export interface Beneficiary {
  beneficiaryId: number;
  customerId: number;
  name: string;
  nickname: string;
  accountNumber: string;
  bankName: string;
  swiftCode: string;
  country: string;
  currency: string;
  createdAt: string;
}

export interface BankCard {
  cardId: number;
  customerId: number;
  accountId: number;
  accountNumber?: string;
  cardHolderName: string;
  maskedNumber: string;
  lastFour: string;
  cardType: 'DEBIT' | 'CREDIT';
  network: 'VISA' | 'MASTERCARD';
  tier: 'PLATINUM_NAVY' | 'ROYAL_CYAN' | 'RESERVE_GOLD';
  expiryDate: string;
  creditLimitCents: number;
  spentThisMonthCents: number;
  dailyLimitCents: number;
  status: 'ACTIVE' | 'BLOCKED' | 'EXPIRED';
  contactlessEnabled: boolean;
  internationalEnabled: boolean;
}

export interface LoanRecord {
  loanId: number;
  customerId: number;
  customerName?: string;
  accountId: number;
  loanType: 'PERSONAL' | 'AUTO' | 'MORTGAGE' | 'BUSINESS';
  requestedAmountCents: number;
  approvedAmountCents: number;
  paidAmountCents: number;
  interestRate: number;
  durationMonths: number;
  monthlyPaymentCents: number;
  purpose: string;
  loanStatus: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'PAID_OFF';
  applicationDate: string;
}

export interface BillPaymentRecord {
  billPaymentId: number;
  accountId: number;
  billerName: string;
  category: 'ELECTRICITY' | 'WATER' | 'INTERNET' | 'MOBILE' | 'CREDIT_CARD' | 'TAX';
  consumerNumber: string;
  amountCents: number;
  referenceNumber: string;
  status: string;
  paidAt: string;
}

export interface NotificationItem {
  notificationId: number;
  userId: number;
  title: string;
  message: string;
  category: 'SECURITY' | 'TRANSACTION' | 'LOAN' | 'CARD' | 'SYSTEM';
  isRead: boolean;
  createdAt: string;
}

export interface SupportTicket {
  ticketId: number;
  userId: number;
  userName?: string;
  subject: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  message: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  staffResponse?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  auditId: number;
  userId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  resource: string;
  details: string;
  ipAddress: string;
  createdAt: string;
}

export type ScreenId =
  | 'dashboard'
  | 'accounts'
  | 'transfer'
  | 'transactions'
  | 'beneficiaries'
  | 'bills'
  | 'loans'
  | 'cards'
  | 'notifications'
  | 'profile'
  | 'support'
  | 'admin_dashboard'
  | 'admin_users'
  | 'admin_loans'
  | 'admin_reports'
  | 'admin_audit'
  | 'architecture';
