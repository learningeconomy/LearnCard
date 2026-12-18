import React from 'react';
import { ClrRecordDetails } from './ClrRecordDetails';
import ClrResultWithScaleList from './ClrResultWithScaleList';
import ClrRelationshipChips from './ClrRelationshipChips';
import ClrAlignmentList from './ClrAlignmentList';
import ClrTranscriptEvidenceList from './ClrTranscriptEvidenceList';
import { ClrRecordEndorsementCount } from '../clr-renderer/ClrRecordEndorsementCount';
import type { ClrNormalizedRecord } from 'learn-card-base/helpers/credentials/clr/types';

import { ChevronRight, Award } from 'lucide-react';

import { formatClrDate } from 'learn-card-base/helpers/credentials/clr/renderer';
import { formatAchievementType } from 'learn-card-base/helpers/credentials/clr/helpers';

import type {
    AwardDisplayModel,
    RelationshipGraph,
} from 'learn-card-base/helpers/credentials/clr/renderer';

const ClrAwardsSection: React.FC<{
    awards: AwardDisplayModel[];
    records?: ClrNormalizedRecord[];
    relationships?: RelationshipGraph;
    onSelectRecord?: (id: string) => void;
    onSelectAward?: (award: AwardDisplayModel) => void;
}> = ({ awards, records = [], relationships = {}, onSelectRecord, onSelectAward }) => {
    if (awards.length === 0) return null;

    return (
        <div id="awards" className="space-y-v3-3 scroll-mt-6">
            <div className="flex items-center justify-between px-1 border-b border-grayscale-100 pb-2 mb-4">
                <p className="text-xs font-semibold text-grayscale-500 uppercase tracking-widest">
                    Awards & Recognitions
                </p>
                <p className="text-xs text-grayscale-500">
                    {awards.length} award{awards.length !== 1 ? 's' : ''}
                </p>
            </div>

            <div className="bg-white border border-grayscale-200 rounded-[20px] overflow-hidden">
                {awards.map((award, index) => {
                    const record = records.find(record => record.id === award.sourceCredentialId);
                    const key = `${award.sourceCredentialId}-${index}`;
                    const rowContent = (
                        <>
                            <div className="shrink-0 w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center">
                                <Award className="w-5 h-5 text-amber-600" />
                            </div>

                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-grayscale-900 leading-snug">
                                    {award.name?.value ?? 'Award'}
                                </p>
                                <div className="flex items-center gap-1.5 mt-0.5 text-xs text-grayscale-500 flex-wrap">
                                    <span>
                                        {formatAchievementType(award.achievementType.value)}
                                    </span>
                                    {award.earnedAt?.value && (
                                        <>
                                            <span className="text-grayscale-300">•</span>
                                            <span>{formatClrDate(award.earnedAt.value)}</span>
                                        </>
                                    )}
                                </div>
                                {award.description?.value && (
                                    <p className="text-xs text-grayscale-600 leading-relaxed mt-1.5 line-clamp-2">
                                        {award.description.value}
                                    </p>
                                )}
                                {!record && award.criteria?.value && (
                                    <p className="text-xs text-grayscale-500 leading-relaxed mt-1 italic line-clamp-2">
                                        {award.criteria.value}
                                    </p>
                                )}
                            </div>

                            <ClrRecordEndorsementCount recordId={award.sourceCredentialId} />
                            {onSelectAward && (
                                <ChevronRight className="w-5 h-5 text-grayscale-400 shrink-0" />
                            )}
                        </>
                    );

                    const rowClassName =
                        'w-full flex items-center gap-4 px-3 sm:px-5 py-4 border-b border-grayscale-100 last:border-0 text-left odd:bg-white even:bg-grayscale-50 transition-colors';

                    return (
                        <div key={key}>
                            {onSelectAward ? (
                                <button
                                    type="button"
                                    className={rowClassName}
                                    onClick={() => onSelectAward(award)}
                                >
                                    {rowContent}
                                </button>
                            ) : (
                                <div className={rowClassName}>{rowContent}</div>
                            )}
                            {(award.results.length > 0 ||
                                award.alignments.length > 0 ||
                                award.evidence.length > 0 ||
                                record ||
                                relationships[award.sourceCredentialId]?.length) && (
                                <div className="px-3 pb-4 sm:px-5">
                                    <ClrResultWithScaleList results={award.results} />
                                    {award.alignments.length > 0 && (
                                        <ClrAlignmentList alignments={award.alignments} />
                                    )}
                                    {award.evidence.length > 0 && (
                                        <ClrTranscriptEvidenceList evidence={award.evidence} />
                                    )}
                                    <ClrRecordDetails record={record} />
                                    <ClrRelationshipChips
                                        relationships={
                                            relationships[award.sourceCredentialId] ?? []
                                        }
                                        onSelectRecord={onSelectRecord}
                                    />
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default ClrAwardsSection;
