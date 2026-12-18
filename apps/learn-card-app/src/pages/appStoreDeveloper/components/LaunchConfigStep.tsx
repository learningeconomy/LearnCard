import { useContractProfileFieldLabel } from '../../../hooks/useContractProfileFieldLabel';
import React, { useEffect, useState, useCallback } from 'react';
import * as m from '../../../paraglide/messages.js';
import { mDynamic } from '../../../i18n/mDynamic';
import {
    AlertCircle,
    Code,
    Play,
    BookOpen,
    PenTool,
    Sparkles,
    Info,
    HelpCircle,
    Server,
} from 'lucide-react';

import { IntegrationGuidePanel } from './IntegrationGuidePanel';
import { AppToggle } from 'learn-card-base/ui/controls/AppToggle';

import type { AppStoreListingCreate, LaunchConfig, AppPermission } from '../types';
import type { ConsentFlowContractDetails } from '@learncard/types';
import { PERMISSION_OPTIONS } from '../types';
import { ConsentFlowContractSelector } from './ConsentFlowContractSelector';
import { contractCategoryNameToCategoryMetadata } from 'learn-card-base';

interface LaunchConfigStepProps {
    data: Partial<AppStoreListingCreate>;
    onChange: (data: Partial<AppStoreListingCreate>) => void;
    errors: Record<string, string>;
    onPreview?: () => void;
    /** Only the fields: no heading, help card, or config preview (used inside the listing editor). */
    fieldsOnly?: boolean;
}

export const LaunchConfigStep: React.FC<LaunchConfigStepProps> = ({
    data,
    onChange,
    errors,
    onPreview,
    fieldsOnly = false,
}) => {
    const getProfileFieldLabel = useContractProfileFieldLabel();
    const [selectedContract, setSelectedContract] = useState<ConsentFlowContractDetails | null>(
        null
    );
    const [showGuide, setShowGuide] = useState(false);

    const [config, setConfig] = useState<LaunchConfig>(() => {
        try {
            return data.launch_config_json ? JSON.parse(data.launch_config_json) : {};
        } catch {
            return {};
        }
    });

    useEffect(() => {
        try {
            const newConfig = data.launch_config_json ? JSON.parse(data.launch_config_json) : {};
            setConfig(newConfig);
        } catch {
            // Keep current config if JSON is invalid
        }
    }, [data.launch_type]);

    const updateConfig = (updates: Partial<LaunchConfig>) => {
        const newConfig = { ...config, ...updates };
        setConfig(newConfig);
        onChange({ launch_config_json: JSON.stringify(newConfig, null, 2) });
    };

    const renderConfigFields = () => {
        switch (data.launch_type) {
            case 'EMBEDDED_IFRAME':
                return (
                    <div className="space-y-v3-5">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1">
                                {m['developerPortal.components.launchConfigStep.embedUrl']()}
                            </label>

                            <input
                                type="url"
                                value={config.url || ''}
                                onChange={e => updateConfig({ url: e.target.value })}
                                placeholder="https://yourapp.com/embed"
                                className={`w-full px-4 py-2.5 bg-white border rounded-xl text-sm text-gray-700 placeholder-gray-400 focus:outline-hidden focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 ${
                                    errors.url ? 'border-red-300' : 'border-gray-200'
                                }`}
                            />

                            {errors.url && (
                                <p className="text-sm text-red-500 mt-1">{errors.url}</p>
                            )}
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1">
                                {m[
                                    'developerPortal.components.launchConfigStep.permissionsNeeded'
                                ]()}
                            </label>

                            <p className="text-xs text-gray-400 mb-2">
                                {m[
                                    'developerPortal.components.launchConfigStep.permissionsNeededDesc'
                                ]()}
                            </p>

                            <div className="space-y-v3-2">
                                {PERMISSION_OPTIONS.map(permission => (
                                    <label
                                        key={permission.value}
                                        className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl cursor-pointer hover:bg-gray-100 transition-colors"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={
                                                config.permissions?.includes(permission.value) ||
                                                false
                                            }
                                            onChange={e => {
                                                const current = config.permissions || [];
                                                const newPermissions = e.target.checked
                                                    ? [...current, permission.value]
                                                    : current.filter(
                                                          (p: AppPermission) =>
                                                              p !== permission.value
                                                      );
                                                updateConfig({ permissions: newPermissions });
                                            }}
                                            className="w-4 h-4 text-cyan-600 rounded-sm mt-0.5"
                                        />

                                        <div>
                                            <span className="text-sm font-medium text-gray-700">
                                                {mDynamic(permission.labelKey)}
                                            </span>

                                            <p className="text-xs text-gray-500 mt-0.5">
                                                {mDynamic(permission.descriptionKey)}
                                            </p>
                                        </div>
                                    </label>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1">
                                {m[
                                    'developerPortal.components.launchConfigStep.consentFlowContract'
                                ]()}{' '}
                                <span className="text-gray-400 font-normal">
                                    {m[
                                        'developerPortal.components.createConsentContractModal.optional'
                                    ]()}
                                </span>
                            </label>

                            <p className="text-xs text-gray-400 mb-2">
                                {m[
                                    'developerPortal.components.launchConfigStep.consentFlowContractDesc'
                                ]()}
                            </p>

                            <ConsentFlowContractSelector
                                value={config.contractUri || ''}
                                onChange={uri => updateConfig({ contractUri: uri })}
                                onContractChange={setSelectedContract}
                                error={errors.contractUri}
                            />

                            {selectedContract && (
                                <div className="mt-3 p-3 bg-cyan-50 border border-cyan-100 rounded-lg">
                                    <p className="text-xs text-cyan-700">
                                        <strong>
                                            {m[
                                                'developerPortal.components.launchConfigStep.onInstall'
                                            ]()}
                                        </strong>{' '}
                                        {m[
                                            'developerPortal.components.launchConfigStep.onInstallDesc'
                                        ]()}
                                    </p>

                                    <p className="text-xs text-cyan-700 mt-1">
                                        <strong>
                                            {m[
                                                'developerPortal.components.launchConfigStep.onUninstall'
                                            ]()}
                                        </strong>{' '}
                                        {m[
                                            'developerPortal.components.launchConfigStep.onUninstallDesc'
                                        ]()}
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                );

            case 'SECOND_SCREEN':
                return (
                    <div>
                        <label className="block text-sm font-medium text-gray-600 mb-1">
                            {m['developerPortal.components.launchConfigStep.appUrl']()}
                        </label>

                        <input
                            type="url"
                            value={config.url || ''}
                            onChange={e => updateConfig({ url: e.target.value })}
                            placeholder="https://yourapp.com"
                            className={`w-full px-4 py-2.5 bg-white border rounded-xl text-sm text-gray-700 placeholder-gray-400 focus:outline-hidden focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 ${
                                errors.url ? 'border-red-300' : 'border-gray-200'
                            }`}
                        />

                        {errors.url && <p className="text-sm text-red-500 mt-1">{errors.url}</p>}

                        <p className="text-sm text-gray-400 mt-2">
                            {m['developerPortal.components.launchConfigStep.appUrlDesc1']()}
                        </p>
                    </div>
                );

            case 'DIRECT_LINK':
                return (
                    <div className="space-y-v3-5">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1">
                                {m['developerPortal.components.launchConfigStep.appUrl']()}
                            </label>

                            <input
                                type="url"
                                value={config.url || ''}
                                onChange={e => updateConfig({ url: e.target.value })}
                                placeholder="https://yourapp.com"
                                className={`w-full px-4 py-2.5 bg-white border rounded-xl text-sm text-gray-700 placeholder-gray-400 focus:outline-hidden focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 ${
                                    errors.url ? 'border-red-300' : 'border-gray-200'
                                }`}
                            />

                            {errors.url && (
                                <p className="text-sm text-red-500 mt-1">{errors.url}</p>
                            )}

                            <p className="text-sm text-gray-400 mt-2">
                                {m['developerPortal.components.launchConfigStep.appUrlDesc2']()}
                            </p>
                        </div>

                        {/* {m['developerPortal.components.launchConfigStep.skipInstallation']()} Toggle - only shown for Plugin category */}
                        {data.category === 'plugin' && (
                            <div className="flex items-center justify-between gap-4">
                                <div className="flex-1 pr-4">
                                    <p className="text-sm font-medium text-gray-700">
                                        {m[
                                            'developerPortal.components.launchConfigStep.skipInstallation'
                                        ]()}
                                    </p>
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        {m[
                                            'developerPortal.components.launchConfigStep.skipInstallationDesc'
                                        ]()}
                                    </p>
                                </div>
                                <AppToggle
                                    checked={config.skipInstallation || false}
                                    onCheckedChange={checked =>
                                        updateConfig({ skipInstallation: checked })
                                    }
                                    aria-label={m[
                                        'developerPortal.components.launchConfigStep.skipInstallation'
                                    ]()}
                                />
                            </div>
                        )}
                    </div>
                );

            case 'CONSENT_REDIRECT': {
                const readCategories =
                    selectedContract?.contract?.read?.credentials?.categories || {};
                const writeCategories =
                    selectedContract?.contract?.write?.credentials?.categories || {};
                const hasReadCategories = Object.keys(readCategories).length > 0;
                const hasWriteCategories = Object.keys(writeCategories).length > 0;

                return (
                    <div className="space-y-v3-5">
                        <ConsentFlowContractSelector
                            value={config.contractUri || ''}
                            onChange={uri => updateConfig({ contractUri: uri })}
                            onContractChange={setSelectedContract}
                            error={errors.contractUri}
                        />

                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1">
                                {m['developerPortal.components.launchConfigStep.redirectUri']()}
                            </label>

                            <input
                                type="url"
                                value={config.redirectUri || ''}
                                onChange={e => updateConfig({ redirectUri: e.target.value })}
                                placeholder="https://yourapp.com/callback"
                                className={`w-full px-4 py-2.5 bg-white border rounded-xl text-sm text-gray-700 placeholder-gray-400 focus:outline-hidden focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 ${
                                    errors.redirectUri ? 'border-red-300' : 'border-gray-200'
                                }`}
                            />

                            {errors.redirectUri && (
                                <p className="text-sm text-red-500 mt-1">{errors.redirectUri}</p>
                            )}

                            <p className="text-sm text-gray-400 mt-1">
                                {m['developerPortal.components.launchConfigStep.redirectUriDesc']()}
                            </p>
                        </div>

                        {/* Contract Permissions Display */}
                        {selectedContract && (
                            <div className="space-y-v3-4">
                                <label className="block text-sm font-medium text-gray-600">
                                    {m[
                                        'developerPortal.components.launchConfigStep.contractPermissions'
                                    ]()}
                                </label>

                                {/* Read Permissions */}
                                <div className="bg-cyan-50 border border-cyan-100 rounded-xl p-4">
                                    <div className="flex items-center gap-2 mb-3">
                                        <BookOpen className="w-4 h-4 text-cyan-600" />
                                        <span className="text-sm font-medium text-cyan-700">
                                            {m[
                                                'developerPortal.components.launchConfigStep.readAccess'
                                            ]()}
                                        </span>
                                    </div>

                                    {hasReadCategories ? (
                                        <div className="flex flex-wrap gap-2">
                                            {Object.keys(readCategories).map(category => {
                                                const metadata =
                                                    contractCategoryNameToCategoryMetadata(
                                                        category
                                                    );
                                                return (
                                                    <span
                                                        key={category}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-cyan-700 rounded-full text-xs font-medium border border-cyan-200"
                                                    >
                                                        {metadata?.IconWithShape && (
                                                            <metadata.IconWithShape className="w-4 h-4" />
                                                        )}
                                                        {getProfileFieldLabel(category) ??
                                                            (metadata?.title || category)}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-cyan-600 italic">
                                            {m[
                                                'developerPortal.components.launchConfigStep.noReadPermissions'
                                            ]()}
                                        </p>
                                    )}
                                </div>

                                {/* Write Permissions */}
                                <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-4">
                                    <div className="flex items-center gap-2 mb-3">
                                        <PenTool className="w-4 h-4 text-emerald-600" />
                                        <span className="text-sm font-medium text-emerald-700">
                                            {m[
                                                'developerPortal.components.launchConfigStep.writeAccess'
                                            ]()}
                                        </span>
                                    </div>

                                    {hasWriteCategories ? (
                                        <div className="flex flex-wrap gap-2">
                                            {Object.keys(writeCategories).map(category => {
                                                const metadata =
                                                    contractCategoryNameToCategoryMetadata(
                                                        category
                                                    );
                                                return (
                                                    <span
                                                        key={category}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-emerald-700 rounded-full text-xs font-medium border border-emerald-200"
                                                    >
                                                        {metadata?.IconWithShape && (
                                                            <metadata.IconWithShape className="w-4 h-4" />
                                                        )}
                                                        {getProfileFieldLabel(category) ??
                                                            (metadata?.title || category)}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-emerald-600 italic">
                                            {m[
                                                'developerPortal.components.launchConfigStep.noWritePermissions'
                                            ]()}
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}

                        {!selectedContract && config.contractUri && (
                            <div className="bg-gray-50 border border-gray-200 rounded-xl p-4">
                                <p className="text-sm text-gray-500 italic">
                                    {m[
                                        'developerPortal.components.launchConfigStep.selectContractToView'
                                    ]()}
                                </p>
                            </div>
                        )}
                    </div>
                );
            }

            case 'SERVER_HEADLESS':
                return (
                    <div className="space-y-v3-5">
                        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                            <div className="flex gap-3">
                                <Server className="w-5 h-5 text-emerald-600 shrink-0" />

                                <div className="text-sm text-emerald-800">
                                    <p className="font-medium">
                                        {m[
                                            'developerPortal.components.launchConfigStep.serverToServer'
                                        ]()}
                                    </p>

                                    <p className="mt-1">
                                        {m[
                                            'developerPortal.components.launchConfigStep.serverToServerDesc'
                                        ]()}
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                );

            case 'AI_TUTOR':
                return (
                    <div className="space-y-v3-5">
                        <div className="p-4 bg-violet-50 border border-violet-200 rounded-xl">
                            <div className="flex gap-3">
                                <Sparkles className="w-5 h-5 text-violet-600 shrink-0" />

                                <div className="text-sm text-violet-800">
                                    <p className="font-medium">
                                        {m[
                                            'developerPortal.components.launchConfigStep.aiTutorIntegration'
                                        ]()}
                                    </p>

                                    <p className="mt-1">
                                        {m[
                                            'developerPortal.components.launchConfigStep.aiTutorIntegrationDesc'
                                        ]()}
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-1">
                                {m['developerPortal.components.launchConfigStep.aiTutorUrl']()}{' '}
                                <span className="text-red-500">*</span>
                            </label>

                            <input
                                type="url"
                                value={config.aiTutorUrl || ''}
                                onChange={e => updateConfig({ aiTutorUrl: e.target.value })}
                                placeholder="https://yourtutor.com"
                                className={`w-full px-4 py-2.5 bg-white border rounded-xl text-sm text-gray-700 placeholder-gray-400 focus:outline-hidden focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 ${
                                    errors.aiTutorUrl ? 'border-red-300' : 'border-gray-200'
                                }`}
                            />

                            {errors.aiTutorUrl && (
                                <p className="text-sm text-red-500 mt-1">{errors.aiTutorUrl}</p>
                            )}

                            <p className="text-sm text-gray-400 mt-1">
                                {m['developerPortal.components.launchConfigStep.aiTutorUrlDesc']()}{' '}
                                <code className="text-xs bg-gray-100 px-1 py-0.5 rounded-sm">
                                    {config.aiTutorUrl || 'https://yourtutor.com'}
                                    /chats?topic=...
                                </code>
                            </p>
                        </div>

                        <ConsentFlowContractSelector
                            value={config.contractUri || ''}
                            onChange={uri => updateConfig({ contractUri: uri })}
                            onContractChange={setSelectedContract}
                            error={errors.contractUri}
                        />

                        <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl">
                            <div className="flex gap-3">
                                <Info className="w-5 h-5 text-gray-500 shrink-0" />

                                <div className="text-sm text-gray-600">
                                    <p className="font-medium">
                                        {m[
                                            'developerPortal.components.launchConfigStep.howAiTutorWorks'
                                        ]()}
                                    </p>

                                    <ol className="mt-2 space-y-v3-1 list-decimal list-inside text-xs">
                                        <li>
                                            {m[
                                                'developerPortal.components.launchConfigStep.aiTutorStep1'
                                            ]()}
                                        </li>
                                        <li>
                                            {m[
                                                'developerPortal.components.launchConfigStep.aiTutorStep2'
                                            ]()}
                                        </li>
                                        <li>
                                            {m[
                                                'developerPortal.components.launchConfigStep.aiTutorStep3'
                                            ]()}
                                        </li>
                                        <li>
                                            {m[
                                                'developerPortal.components.launchConfigStep.aiTutorStep4'
                                            ]()}
                                        </li>
                                    </ol>
                                </div>
                            </div>
                        </div>
                    </div>
                );

            default:
                return null;
        }
    };

    if (fieldsOnly) return <div className="space-y-v3-5">{renderConfigFields()}</div>;

    return (
        <div className="space-y-v3-6">
            <div className="text-center mb-6">
                <div className="flex items-center justify-center gap-2">
                    <h2 className="text-xl font-semibold text-gray-700">
                        {m['developerPortal.components.launchConfigStep.title']()}
                    </h2>

                    {data.launch_type && (
                        <button
                            onClick={() => setShowGuide(true)}
                            className="p-1.5 text-cyan-600 hover:bg-cyan-50 rounded-lg transition-colors"
                            title={m[
                                'developerPortal.components.launchConfigStep.viewIntegrationGuide'
                            ]()}
                        >
                            <HelpCircle className="w-5 h-5" />
                        </button>
                    )}
                </div>

                <p className="text-sm text-gray-500 mt-1">
                    {m['developerPortal.components.launchConfigStep.description']()}
                </p>
            </div>

            {/* Integration Guide Helper Button */}
            {data.launch_type && (
                <button
                    onClick={() => setShowGuide(true)}
                    className="w-full flex items-center gap-3 p-4 bg-linear-to-r/srgb from-cyan-50 to-indigo-50 border border-cyan-200 rounded-xl hover:from-cyan-100 hover:to-indigo-100 transition-colors text-left"
                >
                    <div className="p-2 bg-cyan-100 rounded-lg">
                        <BookOpen className="w-5 h-5 text-cyan-600" />
                    </div>

                    <div className="flex-1">
                        <h4 className="text-sm font-medium text-gray-800">
                            {m['developerPortal.components.launchConfigStep.needHelpIntegrating']()}
                        </h4>

                        <p className="text-xs text-gray-500 mt-0.5">
                            {m[
                                'developerPortal.components.launchConfigStep.needHelpIntegratingDesc'
                            ]()}
                        </p>
                    </div>

                    <div className="text-cyan-600">
                        <HelpCircle className="w-5 h-5" />
                    </div>
                </button>
            )}

            {renderConfigFields()}

            {/* JSON Preview */}
            <div className="mt-6">
                <div className="flex items-center gap-2 mb-2">
                    <Code className="w-4 h-4 text-gray-400" />

                    <span className="text-sm font-medium text-gray-500">
                        {m['developerPortal.components.launchConfigStep.configPreview']()}
                    </span>
                </div>

                <pre className="p-4 bg-gray-800 text-gray-100 rounded-xl text-xs overflow-x-auto">
                    {JSON.stringify(config, null, 2) || '{}'}
                </pre>
            </div>

            {/* Preview Button */}
            {data.launch_type === 'EMBEDDED_IFRAME' && config.url && onPreview && (
                <div className="mt-6 p-4 bg-indigo-50 border border-indigo-200 rounded-xl">
                    <div className="flex items-center justify-between">
                        <div>
                            <h4 className="text-sm font-medium text-indigo-800">
                                {m[
                                    'developerPortal.components.launchConfigStep.testYourIntegration'
                                ]()}
                            </h4>
                            <p className="text-xs text-indigo-600 mt-0.5">
                                {m[
                                    'developerPortal.components.launchConfigStep.testYourIntegrationDesc'
                                ]()}
                            </p>
                        </div>

                        <button
                            onClick={onPreview}
                            className="flex items-center gap-2 px-4 py-2 bg-indigo-500 text-white rounded-xl text-sm font-medium hover:bg-indigo-600 transition-colors"
                        >
                            <Play className="w-4 h-4" />
                            {m['developerPortal.components.launchConfigStep.previewApp']()}
                        </button>
                    </div>
                </div>
            )}
            {/* Integration Guide Panel */}
            <IntegrationGuidePanel
                isOpen={showGuide}
                onClose={() => setShowGuide(false)}
                launchType={data.launch_type || ''}
                selectedPermissions={config.permissions || []}
                contractUri={config.contractUri}
                webhookUrl={config.webhookUrl}
            />
        </div>
    );
};
