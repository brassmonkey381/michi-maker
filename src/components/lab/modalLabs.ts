/**
 * MIC-086 round 4: every batch's lab entries in one list, for /lab/modals and the screenshot crawl.
 */
import { LAB_A } from '@/components/lab/modalLabA';
import { LAB_B } from '@/components/lab/modalLabB';
import { LAB_C } from '@/components/lab/modalLabC';
import { LAB_D } from '@/components/lab/modalLabD';
import { LAB_E } from '@/components/lab/modalLabE';

export const LAB_EXTRA = [...LAB_A, ...LAB_B, ...LAB_C, ...LAB_D, ...LAB_E];
