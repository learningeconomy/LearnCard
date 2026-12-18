import React, { lazy, Suspense, useSyncExternalStore } from 'react';
import type { VC } from '@learncard/types';
import {
    createClrRecordSelection,
    createClrRecordMap,
    type ClrLayoutKind,
    type ClrNavigableRecord,
    inferClrLayout,
    type ClrRecordNavigator,
    type ClrTranscriptDisplayModel,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import { getClrIssuerLogo } from 'learn-card-base/helpers/credentials/clr/kind';
import ClrGenericRecordDetailPanel from '../clr-transcript/ClrGenericRecordDetailPanel';
import ClrCourseDetailPanel from '../clr-transcript/ClrCourseDetailPanel';
import ClrProgramDetailPanel from '../clr-transcript/ClrProgramDetailPanel';
import ClrAssessmentDetailPanel from '../clr-transcript/ClrAssessmentDetailPanel';
import ClrCompetencyDetailPanel from '../clr-transcript/ClrCompetencyDetailPanel';
import type { ClrVerificationSession } from '../clr-transcript/useClrVerification';
import { isClrPublisherVerified } from 'learn-card-base/helpers/credentials/clr/verification';
import type { ClrEndorsementView } from './ClrChildEndorsements';

const ClrChildEndorsements = lazy(() => import('./ClrChildEndorsements'));

type ClrRecordNavigatorOptions = {
    model: ClrTranscriptDisplayModel;
    layout?: ClrLayoutKind;
    records?: ReadonlyMap<string, ClrNavigableRecord>;
    boost: VC;
    adminMode: boolean;
    openPanel: (panel: React.ReactElement) => void;
    verificationSession?: ClrVerificationSession;
    endorsementView?: ClrEndorsementView;
    onEndorsementDeleted?: () => void;
};

const LiveRecordDetails = ({
    session,
    model,
    panel,
}: {
    session: ClrVerificationSession;
    model: ClrTranscriptDisplayModel;
    panel: React.ReactElement;
}) => {
    const snapshot = useSyncExternalStore(
        session.subscribe,
        session.getSnapshot,
        session.getSnapshot
    );
    const liveModel = {
        ...model,
        verification: {
            ...model.verification,
            snapshot,
            credentialVerified: isClrPublisherVerified(snapshot),
        },
    };
    return React.cloneElement(panel as React.ReactElement<{ model?: ClrTranscriptDisplayModel }>, {
        model: liveModel,
    });
};

export const createClrRecordNavigator = ({
    model,
    layout = inferClrLayout(model.canonical).kind,
    records = createClrRecordMap(model),
    boost,
    adminMode,
    openPanel: sendPanel,
    verificationSession,
    endorsementView,
    onEndorsementDeleted,
}: ClrRecordNavigatorOptions): ClrRecordNavigator => {
    const openPanel = (panel: React.ReactElement) => {
        sendPanel(
            verificationSession ? (
                <LiveRecordDetails session={verificationSession} model={model} panel={panel} />
            ) : (
                panel
            )
        );
    };
    const issuerLogo = getClrIssuerLogo(model);
    const navigator = createClrRecordSelection(
        model,
        selected => {
            const recordId = selected.record.sourceCredentialId;
            const endorsementSection = endorsementView ? (
                <Suspense>
                    <ClrChildEndorsements
                        view={endorsementView}
                        learnerDid={model.canonical.collection.subjectId?.value}
                        record={model.canonical.records.find(record => record.id === recordId)}
                        parentTitle={model.canonical.collection.name?.value ?? ''}
                        onEndorsementDeleted={onEndorsementDeleted}
                    />
                </Suspense>
            ) : undefined;
            if (layout !== 'academic') {
                openPanel(
                    <ClrGenericRecordDetailPanel
                        record={selected.record}
                        model={model}
                        onSelectRecord={navigator.selectRecord}
                        adminMode={adminMode}
                        prominentFields
                        endorsementSection={endorsementSection}
                    />
                );
                return;
            }
            switch (selected.kind) {
                case 'course':
                    openPanel(
                        <ClrCourseDetailPanel
                            course={selected.record}
                            boost={boost}
                            model={model}
                            onSelectRecord={navigator.selectRecord}
                            adminMode={adminMode}
                            issuerName={model.header.issuerName?.value}
                            issuerLogo={issuerLogo}
                            endorsementSection={endorsementSection}
                        />
                    );
                    break;
                case 'program':
                    openPanel(
                        <ClrProgramDetailPanel
                            program={selected.record}
                            boost={boost}
                            model={model}
                            onSelectRecord={navigator.selectRecord}
                            adminMode={adminMode}
                            issuerName={model.header.issuerName?.value}
                            issuerLogo={issuerLogo}
                            endorsementSection={endorsementSection}
                        />
                    );
                    break;
                case 'assessment':
                    openPanel(
                        <ClrAssessmentDetailPanel
                            assessment={selected.record}
                            boost={boost}
                            model={model}
                            onSelectRecord={navigator.selectRecord}
                            adminMode={adminMode}
                            issuerName={model.header.issuerName?.value}
                            issuerLogo={issuerLogo}
                            endorsementSection={endorsementSection}
                        />
                    );
                    break;
                case 'award':
                case 'other':
                    openPanel(
                        <ClrGenericRecordDetailPanel
                            record={selected.record}
                            model={model}
                            onSelectRecord={navigator.selectRecord}
                            adminMode={adminMode}
                            endorsementSection={endorsementSection}
                        />
                    );
                    break;
                case 'competency':
                    openPanel(
                        <ClrCompetencyDetailPanel
                            model={model}
                            initialCompetencyId={selected.record.sourceCredentialId}
                            onSelectRecord={navigator.selectRecord}
                            adminMode={adminMode}
                            endorsementSection={endorsementSection}
                        />
                    );
                    break;
            }
        },
        records
    );

    return navigator;
};
