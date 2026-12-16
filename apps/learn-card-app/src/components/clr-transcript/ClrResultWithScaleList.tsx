import {
    getClrResultLabel,
    getResultDisplayValue,
} from 'learn-card-base/helpers/credentials/clr/presentation';
import React from 'react';
import * as m from '../../paraglide/messages.js';

import ClrSourceInfo from './ClrSourceInfo';
import { ClrRecordDrawerSection } from './ClrRecordDrawerSection';

import type {
    AlignmentDisplayModel,
    ResultDisplayModel,
    RubricLevelDisplayModel,
} from 'learn-card-base/helpers/credentials/clr/renderer';

const ResultAlignment: React.FC<{ alignment: AlignmentDisplayModel }> = ({ alignment }) => {
    const name = alignment.targetName?.value ?? alignment.targetCode?.value;
    if (!name) return null;

    const framework = alignment.targetFramework?.value;
    const content = (
        <>
            Aligns to {name}
            {framework ? ` (${framework})` : ''}
        </>
    );

    return alignment.targetUrl?.value ? (
        <a
            href={alignment.targetUrl.value}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-grayscale-700 underline-offset-2 hover:text-grayscale-900 hover:underline"
        >
            {content}
        </a>
    ) : (
        <p className="text-xs text-grayscale-500">{content}</p>
    );
};

const isStatusResult = (result: ResultDisplayModel): boolean =>
    result.resultType?.value === 'Status' ||
    (!result.value && Boolean(result.status) && !result.achievedLevel);

const RubricScale: React.FC<{
    levels: RubricLevelDisplayModel[];
    achieved?: RubricLevelDisplayModel;
    required?: RubricLevelDisplayModel;
}> = ({ levels, achieved, required }) => (
    <div className="space-y-v3-1.5" role="list" aria-label="Rubric scale">
        {levels.map(level => {
            const isAchieved =
                (level.id !== undefined && level.id === achieved?.id) ||
                level.name === achieved?.name;
            const isRequired =
                (level.id !== undefined && level.id === required?.id) ||
                level.name === required?.name;

            return (
                <div
                    key={level.id ?? level.name}
                    role="listitem"
                    className={`rounded-xl border px-3 py-2 ${
                        isAchieved
                            ? 'border-grayscale-900 bg-grayscale-900 text-white'
                            : 'border-grayscale-200 bg-grayscale-50 text-grayscale-700'
                    }`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium">{level.name}</span>
                        {isRequired && (
                            <span
                                className={`text-[10px] font-medium ${
                                    isAchieved ? 'text-white' : 'text-grayscale-500'
                                }`}
                            >
                                passing
                            </span>
                        )}
                    </div>
                    {isAchieved && level.description && (
                        <p className="mt-1 text-xs leading-relaxed text-grayscale-100">
                            {level.description}
                        </p>
                    )}
                </div>
            );
        })}
    </div>
);

const OrdinalScale: React.FC<{
    values: string[];
    achieved: string;
    required?: string;
}> = ({ values, achieved, required }) => (
    <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}
        role="img"
        aria-label={`Scale: ${values.join(', ')}; achieved ${achieved}${
            required ? `; passing ${required}` : ''
        }`}
    >
        {values.map(value => {
            const isAchieved = value === achieved;
            const isRequired = value === required;

            return (
                <div key={value} className="min-w-0 text-center">
                    <div
                        className={`h-2 rounded-full ${
                            isAchieved ? 'bg-grayscale-900' : 'bg-grayscale-100'
                        }`}
                    />
                    <p
                        className={`mt-1 truncate text-[10px] ${
                            isAchieved ? 'font-semibold text-grayscale-900' : 'text-grayscale-500'
                        }`}
                    >
                        {value}
                    </p>
                    {isRequired && (
                        <p className="text-[9px] font-medium text-grayscale-500">passing</p>
                    )}
                </div>
            );
        })}
    </div>
);

const NumericScale: React.FC<{
    min: string;
    max: string;
    value: string | number | boolean;
    required?: string;
}> = ({ min, max, value, required }) => {
    const numericMin = Number(min);
    const numericMax = Number(max);
    const numericValue = Number(value);
    const numericRequired = required === undefined ? undefined : Number(required);

    if (
        !Number.isFinite(numericMin) ||
        !Number.isFinite(numericMax) ||
        !Number.isFinite(numericValue) ||
        numericMax <= numericMin
    ) {
        return (
            <p className="text-xs text-grayscale-500">
                Scale: {min}–{max}
            </p>
        );
    }

    const position = Math.min(
        100,
        Math.max(0, ((numericValue - numericMin) / (numericMax - numericMin)) * 100)
    );
    const requiredPosition =
        numericRequired !== undefined && Number.isFinite(numericRequired)
            ? Math.min(
                  100,
                  Math.max(0, ((numericRequired - numericMin) / (numericMax - numericMin)) * 100)
              )
            : undefined;

    return (
        <div
            // Keep endpoint labels and physical marker offsets on the same numeric axis in RTL.
            dir="ltr"
            role="img"
            aria-label={
                required !== undefined
                    ? m['clrRenderer.numericScaleWithPassing']({
                          min,
                          max,
                          value: String(value),
                          required,
                      })
                    : m['clrRenderer.numericScale']({ min, max, value: String(value) })
            }
        >
            <div className="relative h-5">
                <div className="absolute inset-x-0 top-2 h-1 rounded-full bg-grayscale-100" />
                <div
                    className="absolute top-0 h-5 w-0.5 bg-grayscale-900"
                    style={{ left: `${position}%` }}
                />
                {requiredPosition !== undefined && (
                    <div
                        className="absolute top-1 h-3 border-l border-dashed border-grayscale-500"
                        style={{ left: `${requiredPosition}%` }}
                        title={`Passing: ${required}`}
                    />
                )}
            </div>
            <div className="flex justify-between text-[10px] text-grayscale-500">
                <span>{min}</span>
                {required !== undefined && <span>passing {required}</span>}
                <span>{max}</span>
            </div>
        </div>
    );
};

const ResultScale: React.FC<{ result: ResultDisplayModel }> = ({ result }) => {
    const value = String(getResultDisplayValue(result));
    if (isStatusResult(result)) {
        return (
            <span className="inline-flex rounded-full border border-grayscale-300 bg-grayscale-100 px-3 py-1 text-xs font-medium text-grayscale-700">
                {value}
            </span>
        );
    }

    if (result.rubricLevels?.length) {
        return (
            <RubricScale
                levels={result.rubricLevels}
                achieved={result.achievedLevel}
                required={result.requiredRubricLevel}
            />
        );
    }

    if (result.allowedValue?.value.length) {
        return (
            <OrdinalScale
                values={result.allowedValue.value}
                achieved={value}
                required={result.requiredValue?.value}
            />
        );
    }

    if (result.valueMin && result.valueMax) {
        return (
            <NumericScale
                min={result.valueMin.value}
                max={result.valueMax.value}
                value={getResultDisplayValue(result)}
                required={result.requiredValue?.value}
            />
        );
    }

    if (result.valueMin || result.valueMax) {
        return (
            <p className="text-xs text-grayscale-500">
                Scale:{' '}
                {result.valueMax
                    ? `maximum ${result.valueMax.value}`
                    : `minimum ${result.valueMin?.value}`}
            </p>
        );
    }

    return !result.resultDescriptionResolved ? (
        <p className="text-xs text-grayscale-400">unlinked result</p>
    ) : null;
};

const ClrResultWithScaleList: React.FC<{
    results: ResultDisplayModel[];
    showResultType?: boolean;
    compact?: boolean;
    drawer?: boolean;
}> = ({ results, showResultType = false, compact = false, drawer = false }) => {
    if (results.length === 0) return null;

    const content = (
        <div className={drawer ? 'divide-y divide-grayscale-200' : 'space-y-v3-2'}>
            {results.map((result, index) => (
                <div
                    key={`${result.resultDescriptionId?.value ?? 'result'}-${index}`}
                    className={
                        drawer
                            ? 'py-3 first:pt-0 last:pb-0'
                            : `rounded-2xl border border-grayscale-200 bg-white ${compact ? 'p-3' : 'p-4'}`
                    }
                >
                    <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-sm font-medium text-grayscale-700">
                                {getClrResultLabel(result)}
                                {showResultType && result.resultType?.value && (
                                    <span className="ml-1 text-grayscale-400">
                                        [{result.resultType.value}]
                                    </span>
                                )}
                            </p>
                            {!isStatusResult(result) && (
                                <p className="mt-0.5 text-lg font-semibold text-grayscale-900">
                                    {String(getResultDisplayValue(result))}
                                </p>
                            )}
                        </div>
                        <ClrSourceInfo
                            field={
                                result.resultDescriptionId ??
                                result.value ??
                                result.status ??
                                result.achievedLevelId
                            }
                            label={result.label?.value ?? 'result scale'}
                        />
                    </div>

                    <ResultScale result={result} />
                    {result.requiredValue && (
                        <p className="mt-2 text-xs text-grayscale-600">
                            {m['clrRenderer.requiredValue']({ value: result.requiredValue.value })}
                        </p>
                    )}
                    {result.requiredLevel && (
                        <p className="mt-2 text-xs text-grayscale-600">
                            {m['clrRenderer.requiredLevel']({
                                value:
                                    result.requiredRubricLevel?.name ?? result.requiredLevel.value,
                            })}
                        </p>
                    )}

                    {result.alignments.length > 0 && (
                        <div className="mt-3 space-y-v3-1">
                            {result.alignments.map((alignment, alignmentIndex) => (
                                <ResultAlignment
                                    key={`${alignment.targetUrl?.value ?? alignment.targetName?.value ?? 'alignment'}-${alignmentIndex}`}
                                    alignment={alignment}
                                />
                            ))}
                        </div>
                    )}
                </div>
            ))}
        </div>
    );

    return drawer ? (
        <ClrRecordDrawerSection
            title={m['developerPortal.credentialBuilder.achievementsList.results']()}
        >
            {content}
        </ClrRecordDrawerSection>
    ) : (
        content
    );
};

export default ClrResultWithScaleList;
