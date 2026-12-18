import React from 'react';

import { Target, ExternalLink } from 'lucide-react';

import { SkillCompetencyCard, isSkillCompetencyAlignment } from 'learn-card-base';
import type { AlignmentDisplayModel } from 'learn-card-base/helpers/credentials/clr/renderer';
import { ClrRecordDrawerSection } from './ClrRecordDrawerSection';
import * as m from '../../paraglide/messages.js';

/**
 * Renders a record's `achievement.alignment[]` entries — the CLR/OB mechanism for tying
 * an achievement (course, degree, competency) to an external competency framework node.
 */
const ClrAlignmentList: React.FC<{
    alignments: AlignmentDisplayModel[];
    title?: string;
    drawer?: boolean;
}> = ({ alignments, title, drawer = false }) => {
    if (alignments.length === 0) return null;

    const rows = (
        <div className="space-y-v3-2">
            {alignments.map((alignment, index) => {
                const name =
                    alignment.targetName?.value ??
                    alignment.targetCode?.value ??
                    'Framework alignment';
                const url = alignment.targetUrl?.value;
                if (
                    !drawer &&
                    isSkillCompetencyAlignment({
                        targetType: alignment.targetType?.value,
                        targetUrl: url,
                    })
                ) {
                    return (
                        <SkillCompetencyCard
                            key={`${name}-${index}`}
                            name={name}
                            frameworkName={alignment.targetFramework?.value}
                            code={alignment.targetCode?.value}
                            description={alignment.targetDescription?.value}
                            sourceUrl={url}
                        />
                    );
                }

                return (
                    <div
                        key={`${name}-${index}`}
                        className={
                            drawer
                                ? 'space-y-v3-1 py-2 first:pt-0'
                                : 'rounded-xl border border-grayscale-200 bg-grayscale-50 px-3.5 py-3 space-y-v3-1'
                        }
                    >
                        <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-grayscale-900 leading-snug">
                                {name}
                            </p>
                            {url && (
                                <a
                                    href={url}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label={name}
                                    className="shrink-0 text-grayscale-400 hover:text-indigo-600"
                                    onClick={e => e.stopPropagation()}
                                >
                                    <ExternalLink className="w-4 h-4" />
                                </a>
                            )}
                        </div>

                        {(alignment.targetCode?.value || alignment.targetFramework?.value) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                {alignment.targetCode?.value && (
                                    <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                                        {alignment.targetCode.value}
                                    </span>
                                )}
                                {alignment.targetFramework?.value && (
                                    <span className="text-[11px] text-grayscale-500">
                                        {alignment.targetFramework.value}
                                    </span>
                                )}
                            </div>
                        )}

                        {alignment.targetDescription?.value && (
                            <p className="text-xs text-grayscale-600 leading-relaxed">
                                {alignment.targetDescription.value}
                            </p>
                        )}
                    </div>
                );
            })}
        </div>
    );

    return drawer ? (
        <ClrRecordDrawerSection title={title ?? m['issueFlow.alignmentsTitle']()}>
            {rows}
        </ClrRecordDrawerSection>
    ) : (
        <div className="bg-white border border-grayscale-200 rounded-2xl p-4 space-y-v3-3">
            <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-grayscale-500" />
                <p className="text-xs font-semibold text-grayscale-600 uppercase tracking-wide">
                    {title ?? 'Aligned Competencies & Frameworks'}
                </p>
            </div>
            {rows}
        </div>
    );
};

export default ClrAlignmentList;
