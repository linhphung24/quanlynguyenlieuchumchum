import { NextRequest } from 'next/server';
import { getRights, Rights } from '@/lib/serverAuth';
import { StepActor } from './workflows';

export const TASK_FEATURE = 'Menu_ProductionTasks';

/** Bước quy trình theo nhóm người làm → quyền cần có trên "Công việc sản xuất". */
export function actorAllowed(r: Rights, actor: StepActor): boolean {
  if (actor === 'manager') return r.create;
  if (actor === 'kitchen') return r.edit;
  return r.view; // store: quầy / trực page chỉ cần quyền xem
}

export async function actorChecker(req: NextRequest) {
  const r = await getRights(req, TASK_FEATURE);
  return { rights: r, canActor: (a: StepActor) => actorAllowed(r, a) };
}
