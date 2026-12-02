import React, { useMemo } from 'react';
import type { VC } from '@learncard/types';
import { normalizeClrTranscriptDisplayModel } from 'learn-card-base/helpers/credentials/clr/renderer';
import * as m from '../../../paraglide/messages.js';

const ClrTranscriptEvidenceList = React.lazy(
    () => import('../../clr-transcript/ClrTranscriptEvidenceList')
);

export const ClrChildReviewContext = ({
    credential,
    parentTitle,
}: {
    credential: VC;
    parentTitle: string;
}) => {
    const evidence = useMemo(() => {
        const model = normalizeClrTranscriptDisplayModel(credential);
        // A standalone Course places its evidence on the course rather than the collection.
        return model.courses[0]?.evidence ?? model.evidence;
    }, [credential]);

    return (
        <div className="w-full space-y-2 px-4 py-2 text-sm text-grayscale-700">
            <p>{m['endorsement.child.fromRecord']({ title: parentTitle })}</p>
            {evidence.length > 0 && (
                <React.Suspense fallback={<p role="status">{m['common.loading']()}</p>}>
                    <ClrTranscriptEvidenceList evidence={evidence} />
                </React.Suspense>
            )}
        </div>
    );
};
