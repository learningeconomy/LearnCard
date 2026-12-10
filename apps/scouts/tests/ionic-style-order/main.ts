import { createElement, Fragment } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { IonCol, IonInput, IonList, IonRow, setupIonicReact } from '@ionic/react';
import '@ionic/react/css/core.css';
import '../../src/tailwind.css';

const mode = new URLSearchParams(location.search).get('mode') === 'ios' ? 'ios' : 'md';
setupIonicReact({ mode, swipeBackEnabled: false });

// Match the utility classes on AddressBookTabs and SideMenuRootLinks. The fixture
// is built with external CSS: Vite's dev-server style tags can mask this bug.
const root = createRoot(document.getElementById('root')!);
flushSync(() => {
    root.render(
        createElement(
            Fragment,
            null,
            createElement(
                IonRow,
                { className: 'w-full max-w-[600px] p-2' },
                createElement(
                    IonCol,
                    { className: 'flex w-full items-center justify-start' },
                    createElement('div', {
                        id: 'search-icon',
                        className:
                            'absolute left-6 top-1/2 transform -translate-y-1/2 z-10 w-[24px] h-[24px]',
                    }),
                    createElement(IonInput, {
                        className: 'bg-grayscale-100 ion-padding rounded-[15px] pl-[48px]!',
                        placeholder: 'Search',
                    })
                )
            ),
            createElement(IonList, { className: 'm-3 rounded-[24px] p-[10px]' })
        )
    );
});
const input = document.querySelector('ion-input')!;
const list = document.querySelector('ion-list')!;

const measure = async (): Promise<void> => {
    const nativeInput = await input.getInputElement();
    await customElements.whenDefined('ion-list');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const inputStyle = getComputedStyle(input);
    const listStyle = getComputedStyle(list);
    const icon = document.getElementById('search-icon')!;
    const iconRight = icon.getBoundingClientRect().right;
    const nativeStyle = getComputedStyle(nativeInput);
    const textStart =
        nativeInput.getBoundingClientRect().left + parseFloat(nativeStyle.paddingLeft);
    const output = document.createElement('pre');
    output.id = 'appearance';
    output.textContent = JSON.stringify({
        mode: input.classList.contains(mode) ? mode : 'unhydrated',
        inputPadding: inputStyle.paddingLeft,
        iconToTextGap: textStart - iconRight,
        listPadding: listStyle.paddingTop,
        listMargin: listStyle.marginTop,
    });
    document.body.appendChild(output);
};

void measure();
