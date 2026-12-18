import React from 'react';

import X from '../svgs/X';
import { ClrRecordDetails } from './ClrRecordDetails';
import { ClipboardCheck } from 'lucide-react';
import { FlatIcon } from 'learn-card-base/components/FlatIcon';
import ClrAlignmentList from './ClrAlignmentList';
import ClrRelationshipChips from './ClrRelationshipChips';
import ClrResultWithScaleList from './ClrResultWithScaleList';
import ClrTranscriptEvidenceList, {
    type ClrEvidenceSourceSummary,
} from './ClrTranscriptEvidenceList';
import ClrCourseCredentialCollapsible from './ClrCourseCredentialCollapsible';

import { useModal } from 'learn-card-base';

import { getRelationshipsForRecord } from 'learn-card-base/helpers/credentials/clr/renderer';
import { summarizeAssessment } from 'learn-card-base/helpers/credentials/clr/helpers';

import type {
    AssessmentDisplayModel,
    ClrTranscriptDisplayModel,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import type { VC } from '@learncard/types';
import { ClrRecordVerificationDetails } from './ClrVerificationSummary';

const ClrAssessmentDetailPanel: React.FC<{
    assessment: AssessmentDisplayModel;
    boost: VC;
    model: ClrTranscriptDisplayModel;
    onSelectRecord?: (recordId: string) => void;
    adminMode?: boolean;
    issuerName?: string;
    issuerLogo?: string;
    showCloseButton?: boolean;
    endorsementSection?: React.ReactNode;
}> = ({
    assessment,
    boost,
    model,
    onSelectRecord,
    adminMode = false,
    issuerName,
    issuerLogo,
    showCloseButton = true,
    endorsementSection,
}) => {
    const record = model.records.find(candidate => candidate.id === assessment.sourceCredentialId);
    const { closeModal } = useModal();
    const summary = summarizeAssessment(assessment);
    const relationships = getRelationshipsForRecord(
        model.relationships,
        assessment.sourceCredentialId
    );

    const evidenceSourceSummaries: Record<string, ClrEvidenceSourceSummary> = {
        [assessment.sourceCredentialId]: {
            kind: 'assessment',
            title: assessment.name?.value ?? 'Assessment',
        },
    };

    return (
        <div className="space-y-v3-5 pb-[100px] h-full bg-grayscale-100 overflow-y-auto">
            <div className="bg-white rounded-b-[30px] overflow-hidden shadow-md px-6 py-5">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                        <p className="text-[22px] text-grayscale-900 leading-tight font-semibold">
                            {assessment.name?.value ?? 'Assessment'}
                        </p>
                        <ClrRecordVerificationDetails
                            node={
                                model.verification.snapshot?.records[assessment.sourceCredentialId]
                            }
                            recordId={assessment.sourceCredentialId}
                            recordName={assessment.name?.value ?? 'Assessment'}
                            publisherDid={model.canonical.collection.publisher?.id?.value}
                        />
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="text-base leading-none text-grayscale-600">
                                <FlatIcon>
                                    <ClipboardCheck className="w-4 h-4" />
                                </FlatIcon>
                            </span>
                            <p className="text-sm text-grayscale-600">
                                {assessment.achievementType.value}
                            </p>
                        </div>
                    </div>
                    {showCloseButton && (
                        <button
                            type="button"
                            onClick={closeModal}
                            className="shrink-0 w-[50px] h-[50px] flex items-center justify-center rounded-full text-grayscale-600 bg-white border-solid border-grayscale-100 border-2 mt-0.5"
                        >
                            <X className="w-6 h-6" />
                        </button>
                    )}
                </div>
            </div>

            <div className="px-5 space-y-v3-5">
                <div className="bg-white shadow-box-bottom rounded-2xl overflow-hidden w-full p-4 space-y-v3-4">
                    <div className="flex gap-3">
                        <div className="bg-grayscale-50 flex flex-col items-center border border-grayscale-200 rounded-2xl px-6 py-4 w-[50%]">
                            <p className="text-2xl font-semibold text-emerald-700 leading-none text-center">
                                {summary.headline}
                            </p>
                            <p className="text-sm font-semibold text-grayscale-600 uppercase mt-1.5">
                                {assessment.isRubric ? 'Typical level' : 'Score'}
                            </p>
                        </div>
                        <div className="bg-grayscale-50 flex flex-col items-center border border-grayscale-200 rounded-2xl px-6 py-4 w-[50%]">
                            <p className="text-2xl font-semibold text-grayscale-900 leading-none">
                                {assessment.results.length}
                            </p>
                            <p className="text-sm font-semibold text-grayscale-600 uppercase mt-1.5">
                                {assessment.isRubric ? 'Criteria' : 'Scores'}
                            </p>
                        </div>
                    </div>

                    {assessment.description?.value && (
                        <div>
                            <h3 className="text-lg font-medium text-grayscale-900 mb-2">
                                Description
                            </h3>
                            <p className="text-base text-grayscale-700 leading-relaxed">
                                {assessment.description.value}
                            </p>
                        </div>
                    )}
                </div>

                {relationships.length > 0 && (
                    <div className="rounded-2xl border border-grayscale-200 bg-white p-4">
                        <ClrRelationshipChips
                            relationships={relationships}
                            onSelectRecord={onSelectRecord}
                        />
                    </div>
                )}

                <ClrResultWithScaleList results={assessment.results} showResultType={adminMode} />

                <ClrRecordDetails record={record} />
                {endorsementSection}

                {assessment.alignments.length > 0 && (
                    <ClrAlignmentList alignments={assessment.alignments} />
                )}

                {assessment.evidence.length > 0 && (
                    <div className="bg-white border border-grayscale-200 rounded-2xl p-4">
                        <ClrTranscriptEvidenceList
                            evidence={assessment.evidence}
                            sourceSummaries={evidenceSourceSummaries}
                        />
                    </div>
                )}

                <ClrCourseCredentialCollapsible
                    course={assessment}
                    issuerName={issuerName}
                    issuerLogo={issuerLogo}
                    skillCount={assessment.alignments.length}
                    credential={boost}
                    record={record}
                />
            </div>
        </div>
    );
};

export default ClrAssessmentDetailPanel;
