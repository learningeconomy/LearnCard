import React, { useEffect, useMemo, useRef, useState } from 'react';

import { m } from '../../paraglide/messages.js';

import type { OccupationDetailsResponse } from 'learn-card-base';
import { ModalTypes, useDeviceTypeByWidth, useModal } from 'learn-card-base';

import CaretDown from '../../components/svgs/CaretDown';
import AiPathwayAvgSalaryDisplay from '../ai-pathways/ai-pathway-careers/AiPathwayAvgSalaryDisplay';
import { WageSourceInfo } from '../ai-pathways/ai-pathway-careers/WageSourceInfo';
import AiPathwayWagePercentileChart from '../ai-pathways/ai-pathway-careers/AiPathwayWagePercentileChart';
import { getSuppliedWagePresentation } from '../ai-pathways/ai-pathway-careers/wage-presentation.selection';
import AiInsightsRoleMenu from './AiInsightsRoleMenu';

type AiInsightsAverageSalaryBoxProps = {
    professionalTitle: string;
    occupation?: OccupationDetailsResponse;
    suggestedOccupations: OccupationDetailsResponse[];
    isLoading?: boolean;
    salaryType?: 'per_year' | 'per_hour';
};

const AiInsightsAverageSalaryBox: React.FC<AiInsightsAverageSalaryBoxProps> = ({
    professionalTitle,
    occupation,
    suggestedOccupations,
    isLoading = false,
    salaryType = 'per_year',
}) => {
    const [selectedOccupation, setSelectedOccupation] = useState<
        OccupationDetailsResponse | undefined
    >(occupation);
    const [isRoleMenuOpen, setIsRoleMenuOpen] = useState(false);
    const roleMenuRef = useRef<HTMLDivElement | null>(null);
    const { isMobile } = useDeviceTypeByWidth();
    const { newModal, closeModal } = useModal({
        desktop: ModalTypes.None,
        mobile: ModalTypes.BottomSheet,
    });

    useEffect(() => {
        setSelectedOccupation(occupation);
    }, [occupation]);

    useEffect(() => {
        const handlePointerDown = (event: PointerEvent) => {
            // The mobile sheet owns dismissal through useModal's onClose callback.
            if (
                !isMobile &&
                isRoleMenuOpen &&
                roleMenuRef.current &&
                !roleMenuRef.current.contains(event.target as Node)
            ) {
                setIsRoleMenuOpen(false);
            }
        };

        document.addEventListener('pointerdown', handlePointerDown);

        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
        };
    }, [isRoleMenuOpen, isMobile]);

    const activeOccupation = useMemo(() => {
        return selectedOccupation ?? occupation;
    }, [occupation, selectedOccupation]);

    const presentation = useMemo(
        () =>
            getSuppliedWagePresentation(
                activeOccupation?.Wages?.NationalWagesList,
                salaryType,
                activeOccupation?.Wages?.WageYear,
                activeOccupation?.Wages?.Metadata
            ),
        [activeOccupation, salaryType]
    );
    const title = useMemo(() => {
        return activeOccupation?.OnetTitle?.trim() || professionalTitle.trim();
    }, [activeOccupation?.OnetTitle, professionalTitle]);
    const handleSelectOccupation = (nextOccupation: OccupationDetailsResponse) => {
        setSelectedOccupation(nextOccupation);
        setIsRoleMenuOpen(false);
        closeModal();
    };

    const handleChooseRole = () => {
        if (suggestedOccupations.length === 0) {
            return;
        }

        if (isMobile) {
            setIsRoleMenuOpen(true);

            newModal(
                <AiInsightsRoleMenu
                    selectedOccupation={selectedOccupation ?? null}
                    handleSelectOccupation={handleSelectOccupation}
                    suggestedOccupations={suggestedOccupations}
                    salaryType={salaryType}
                    variant="sheet"
                />,
                {
                    onClose: () => setIsRoleMenuOpen(false),
                }
            );

            return;
        }

        setIsRoleMenuOpen(open => !open);
    };

    return (
        <div className="relative flex flex-col gap-[30px] w-full max-w-[600px] mx-auto rounded-[15px] bg-white py-[25px] px-[15px] shadow-bottom-4-4 overflow-visible">
            <h2 className="text-[18px] font-bold text-grayscale-900 font-poppins text-start leading-[24px] tracking-[0.32px]">
                {m['wagePresentation.occupationWages']()}
            </h2>

            <div className="rounded-[10px] border border-solid border-grayscale-200 bg-grayscale-50 p-[10px] flex flex-col gap-[10px] items-start">
                <div className="relative flex items-start gap-[10px] w-full" ref={roleMenuRef}>
                    <p className="min-w-0 text-[17px] font-bold text-grayscale-800 font-poppins truncate">
                        {title}
                    </p>
                    <button
                        type="button"
                        aria-label={m['aiInsights.chooseRole']()}
                        aria-expanded={isRoleMenuOpen}
                        onClick={handleChooseRole}
                        className={`ms-auto flex h-[30px] w-[30px] items-center justify-center rounded-full transition-colors p-[5px] ${
                            isRoleMenuOpen ? 'bg-grayscale-200' : 'bg-transparent'
                        }`}
                    >
                        <CaretDown className="h-[25px] w-[25px]" version="2" />
                    </button>

                    {isRoleMenuOpen && suggestedOccupations.length > 0 && !isMobile && (
                        <div className="absolute end-0 top-full z-20 mt-[8px] w-[min(460px,calc(100vw-32px))]">
                            <AiInsightsRoleMenu
                                selectedOccupation={selectedOccupation ?? null}
                                handleSelectOccupation={handleSelectOccupation}
                                suggestedOccupations={suggestedOccupations}
                                salaryType={salaryType}
                            />
                        </div>
                    )}
                </div>

                {isLoading ? (
                    <p className="text-sm text-grayscale-700">
                        {m['aiInsights.findingSalaryData']()}
                    </p>
                ) : activeOccupation && presentation.status === 'available' ? (
                    <AiPathwayAvgSalaryDisplay
                        presentation={presentation}
                        chart={
                            // Keep the chart's decorative marker tiers below the role menu.
                            <div className="isolate">
                                <AiPathwayWagePercentileChart
                                    presentation={presentation}
                                    occupation={title}
                                    interactive={!isRoleMenuOpen}
                                />
                            </div>
                        }
                    />
                ) : (
                    <>
                        <p className="text-sm text-grayscale-700">
                            {salaryType === 'per_hour'
                                ? m['wagePresentation.hourlyUnavailable']()
                                : m['wagePresentation.annualUnavailable']()}
                        </p>
                        <WageSourceInfo attribution={presentation.attribution} />
                    </>
                )}
            </div>
        </div>
    );
};

export default AiInsightsAverageSalaryBox;
