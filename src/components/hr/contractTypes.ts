import type { ContractLite, ContractStatus } from '@/lib/hr/contractRules';

interface FileRef {
  url: string;
  name: string;
}
export interface ContractRow extends ContractLite {
  UserName: string;
  ParentId: number | null;
  SignDate: string | null;
  Position: string;
  Workplace: string;
  WorkingTime: string;
  Content: string;
  Files: FileRef[];
  Note: string;
  TerminateReason: string;
  BaseSalary?: number;
  InsuranceSalary?: number;
  AllowanceText?: string;
  Status: ContractStatus;
  DaysLeft: number | null;
  CreatedBy: string;
  CreatedAt: string;
}
export interface ContractPerson {
  UserId: number;
  Name: string;
  EmployeeCode: string;
  Department: string;
  Position: string;
  EmploymentType: string;
  StartDate: string | null;
  EndDate: string | null;
  Birthday: string | null;
  Gender: string;
  IdNumber: string;
  IdIssueDate: string | null;
  IdIssuePlace: string;
  Address: string;
  Phone: string;
  Nationality: string;
}
