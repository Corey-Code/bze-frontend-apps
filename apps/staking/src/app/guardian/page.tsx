'use client';

import {GuardianPage} from '@/components/guardian/guardian-page';
import {guardianDeps} from '@/query/guardian';

export default function GuardianRoute() {
    return <GuardianPage deps={guardianDeps} />;
}
