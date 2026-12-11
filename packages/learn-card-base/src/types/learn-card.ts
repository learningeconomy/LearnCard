import { AddPlugin } from '@learncard/core';
import { LCALearnCard } from '@learncard/lca-api-plugin';
import { RenderMethodPlugin } from '@learncard/render-method-plugin';
import { SQLitePlugin } from 'learn-card-base/plugins/sqlite/types';
import type { LinkedClaimsPlugin } from '@learncard/linked-claims-plugin';

export type BespokeLearnCard = AddPlugin<
    AddPlugin<AddPlugin<LCALearnCard, LinkedClaimsPlugin>, SQLitePlugin>,
    RenderMethodPlugin
>;
