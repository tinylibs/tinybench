import cspellConfigs from '@cspell/eslint-plugin/configs'
import js from '@eslint/js'
import jsdoc from 'eslint-plugin-jsdoc'
import perfectionist from 'eslint-plugin-perfectionist'
import { defineConfig } from 'eslint/config'
import neostandard, { plugins } from 'neostandard'

export default defineConfig([
  {
    ignores: ['docs/**', 'package/**']
  },
  cspellConfigs.recommended,
  {
    rules: {
      '@cspell/spellchecker': [
        'warn',
        {
          autoFix: true,
          cspell: {
            words: [
              'codegen',
              'evanwashere',
              'fastly',
              'IsHTMLDDA',
              'lagon',
              'Lanczos',
              'Lentz',
              'lockdown',
              'moddable',
              'neostandard',
              'prefactor',
              'quickjs',
              'Quii',
              'spidermonkey',
              'workerd'
            ]
          }
        }
      ]
    }
  },
  js.configs.recommended,
  plugins.promise.configs['flat/recommended'],
  jsdoc.configs['flat/recommended-typescript'],
  {
    rules: {
      'jsdoc/check-tag-names': [
        'warn',
        {
          definedTags: ['defaultValue', 'experimental', 'typeParam'],
          typed: true
        }
      ]
    }
  },
  ...plugins['typescript-eslint'].config(
    {
      extends: [
        ...plugins['typescript-eslint'].configs.strictTypeChecked,
        ...plugins['typescript-eslint'].configs.stylisticTypeChecked
      ],
      languageOptions: {
        parserOptions: {
          projectService: true,
          tsconfigRootDir: import.meta.dirname
        }
      }
    },
    {
      files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
      ...plugins['typescript-eslint'].configs.disableTypeChecked
    }
  ),
  perfectionist.configs['recommended-natural'],
  ...neostandard({
    noJsx: true,
    ts: true
  }),
  {
    // Type tests deliberately use async callbacks without await and `new`
    // for side effects to exercise the public contracts.
    files: ['type-tests/**/*.ts'],
    rules: {
      '@typescript-eslint/require-await': 'off',
      'no-new': 'off'
    }
  }
])
