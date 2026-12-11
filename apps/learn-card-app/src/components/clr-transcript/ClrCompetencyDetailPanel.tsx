import React from 'react';

import X from '../svgs/X';
import { FlatIcon } from 'learn-card-base/components/FlatIcon';
import ClrCompetencyBlock from './ClrCompetencyBlock';
import { CertificateDisplayIcon } from 'learn-card-base';
import { SkillsIcon } from 'learn-card-base/svgs/wallet/SkillsIcon';
import { StudiesIcon } from 'learn-card-base/svgs/wallet/StudiesIcon';

import { useModal } from 'learn-card-base';
import {
    formatClrDate,
    getLinkedCompetencies,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import type {
    ClrTranscriptDisplayModel,
    CompetencyDisplayModel,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import { getRelationshipsForRecord } from 'learn-card-base/helpers/credentials/clr/renderer';

type CompetencySection = {
    id: string;
    dateLabel?: string;
    humanCode?: string;
    title?: string;
    competencies: CompetencyDisplayModel[];
};

const ClrCompetencyDetailPanel: React.FC<{
    model: ClrTranscriptDisplayModel;
    initialCompetencyId?: string;
    onSelectRecord?: (recordId: string) => void;
    adminMode?: boolean;
    endorsementSection?: React.ReactNode;
}> = ({ model, initialCompetencyId, onSelectRecord, adminMode = false, endorsementSection }) => {
    const { competencies: allCompetencies, courses, programs, associations, relationships } = model;
    const competencies = initialCompetencyId
        ? allCompetencies.filter(
              competency =>
                  competency.sourceCredentialId === initialCompetencyId ||
                  competency.achievementId === initialCompetencyId
          )
        : allCompetencies;
    const { closeModal } = useModal();

    const linkedCourseSections = courses.flatMap<CompetencySection>(course => {
        const courseCompetencies = getLinkedCompetencies(
            course.sourceCredentialId,
            competencies,
            associations
        );

        if (courseCompetencies.length === 0) return [];

        return [
            {
                id: `course-${course.sourceCredentialId}`,
                dateLabel: course.earnedAt?.value
                    ? formatClrDate(course.earnedAt.value)
                    : undefined,
                humanCode: course.humanCode?.value,
                title: course.name?.value ?? 'Course',
                competencies: courseCompetencies,
            },
        ];
    });

    const linkedProgramSections = programs.flatMap<CompetencySection>(program => {
        const programCompetencies = getLinkedCompetencies(
            program.sourceCredentialId,
            competencies,
            associations
        );

        if (programCompetencies.length === 0) return [];

        return [
            {
                id: `program-${program.sourceCredentialId}`,
                dateLabel: program.earnedAt?.value
                    ? formatClrDate(program.earnedAt.value)
                    : undefined,
                title: program.name?.value ?? 'Program',
                competencies: programCompetencies,
            },
        ];
    });

    const linkedCompetencyIds = new Set<string>();
    [...linkedCourseSections, ...linkedProgramSections].forEach(section => {
        section.competencies.forEach(competency =>
            linkedCompetencyIds.add(competency.sourceCredentialId)
        );
    });

    const unlinkedCompetencies = competencies.filter(
        competency => !linkedCompetencyIds.has(competency.sourceCredentialId)
    );

    const renderSection = (
        section: CompetencySection,
        icon: React.ReactNode,
        emptyHeader = false
    ) => (
        <div
            key={section.id}
            className="bg-white border border-grayscale-200 rounded-[20px] shadow-box-bottom overflow-hidden w-full"
        >
            {!emptyHeader && section.title && (
                <div className="px-3 py-3 flex items-center gap-2 min-w-0">
                    {section.dateLabel && (
                        <p className="shrink-0 text-base text-grayscale-700">{section.dateLabel}</p>
                    )}
                    {section.dateLabel && <span className="shrink-0 text-grayscale-700">•</span>}
                    <span className="shrink-0 text-grayscale-700">
                        <FlatIcon>{icon}</FlatIcon>
                    </span>
                    {section.humanCode && (
                        <p className="shrink-0 text-base font-semibold text-grayscale-700">
                            {section.humanCode}
                        </p>
                    )}
                    <p className="min-w-0 truncate text-base text-grayscale-700">{section.title}</p>
                </div>
            )}

            <div className="border-b border-grayscale-100 border-solid w-[95%] mx-auto" />

            <div className="p-5 space-y-v3-4">
                {section.competencies.map(competency => (
                    <ClrCompetencyBlock
                        key={competency.sourceCredentialId}
                        competency={competency}
                        record={model.records.find(
                            record => record.id === competency.sourceCredentialId
                        )}
                        relationships={getRelationshipsForRecord(
                            relationships,
                            competency.sourceCredentialId
                        )}
                        onSelectRecord={onSelectRecord}
                        adminMode={adminMode}
                        verificationNode={
                            model.verification.snapshot?.records[competency.sourceCredentialId]
                        }
                        publisherDid={model.canonical.collection.publisher?.id?.value}
                    />
                ))}
            </div>
        </div>
    );

    return (
        <div className="space-y-v3-5 pb-[100px] h-full bg-grayscale-100 overflow-y-auto">
            <div className="bg-white rounded-b-[15px] overflow-hidden shadow-md px-6 py-5">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex-1 flex items-center gap-2 min-w-0">
                        <FlatIcon>
                            <SkillsIcon className="w-6 h-6 text-grayscale-600" />
                        </FlatIcon>
                        <p className="text-[22px] text-grayscale-900 leading-tight font-semibold">
                            {competencies.length}{' '}
                            {competencies.length === 1 ? 'Competency' : 'Competencies'}
                        </p>
                    </div>
                    <button
                        onClick={closeModal}
                        className="shrink-0 w-[50px] h-[50px] flex items-center justify-center rounded-full text-grayscale-600 bg-white border-solid border-grayscale-100 border-2"
                    >
                        <X className="w-6 h-6" />
                    </button>
                </div>
            </div>

            <div className="px-5 space-y-v3-4">
                {endorsementSection}
                {linkedCourseSections.map(section =>
                    renderSection(section, <StudiesIcon className="w-4 h-4" />)
                )}

                {linkedProgramSections.map(section =>
                    renderSection(
                        section,
                        <CertificateDisplayIcon className="w-4 h-4 text-grayscale-500!" />
                    )
                )}

                {unlinkedCompetencies.length > 0 &&
                    renderSection(
                        {
                            id: 'other-competencies',
                            title: undefined,
                            competencies: unlinkedCompetencies,
                        },
                        <SkillsIcon className="w-4 h-4" />,
                        true
                    )}

                {competencies.length === 0 && (
                    <div className="bg-white border border-grayscale-200 rounded-[20px] p-6">
                        <p className="text-sm text-grayscale-600">
                            No competencies were included in this record.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ClrCompetencyDetailPanel;
