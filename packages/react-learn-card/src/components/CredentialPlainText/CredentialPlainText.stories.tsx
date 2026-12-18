import React from 'react';
import type { Meta, StoryObj } from '@storybook/react';

import TruncateTextBox from '../VCDisplayCard2/TruncateTextBox';

const about = 'First line\nSecond line\n\nNew paragraph';
const criteria =
    'Lessons completed:\n- Knife skills practiced until the cuts were consistent and safe under a full dinner service\n* Food safety\n\nLearner story:\nKept the station clean during the practical.';

const meta = {
    title: 'CredentialPlainText',
    component: TruncateTextBox,
} satisfies Meta<typeof TruncateTextBox>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AboutAndCriteria: Story = {
    render: () => (
        <div className="flex max-w-[360px] flex-col gap-4 bg-grayscale-100 p-4">
            <TruncateTextBox headerText="About" text={about} className="description-box" />
            <TruncateTextBox
                headerText="Criteria"
                text={criteria}
                className="criteria-box"
                truncateThreshold={80}
            />
        </div>
    ),
};
