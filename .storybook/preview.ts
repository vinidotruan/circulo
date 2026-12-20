import type { Preview } from '@storybook/angular-vite';
import { componentWrapperDecorator } from '@storybook/angular-vite';
import '../src/styles.scss';

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Tema do app',
      toolbar: {
        title: 'Tema',
        icon: 'mirror',
        items: [
          { value: 'lavanda', title: 'Lavanda (claro)' },
          { value: 'algodao', title: 'Algodão (claro)' },
          { value: 'brisa', title: 'Brisa (claro)' },
          { value: 'mocha', title: 'Mocha (escuro)' },
          { value: 'side', title: 'Lado a lado' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'lavanda' },
  decorators: [
    componentWrapperDecorator(
      (story) => `
        @if (theme === 'side') {
          <div style="display:grid;grid-template-columns:1fr 1fr;min-height:100vh">
            <div class="mm-root" data-theme="lavanda" style="padding:24px">${story}</div>
            <div class="mm-root" data-theme="mocha" style="padding:24px">${story}</div>
          </div>
        } @else {
          <div class="mm-root" [attr.data-theme]="theme" style="padding:24px;min-height:100vh;box-sizing:border-box">${story}</div>
        }`,
      ({ globals }) => ({ theme: globals['theme'] ?? 'lavanda' }),
    ),
  ],
  parameters: {
    layout: 'fullscreen',
    controls: { matchers: { color: /(background|color)$/i, date: /Date$/i } },
    options: { storySort: { order: ['Fundamentos', 'Componentes', 'Telas'] } },
  },
};

export default preview;
