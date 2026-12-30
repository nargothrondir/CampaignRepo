import parser from "@typescript-eslint/parser";
import next from "@next/eslint-plugin-next";
import hooks from "eslint-plugin-react-hooks";

export default [
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser },
    plugins: { "@next/next": next, "react-hooks": hooks },
    rules: {
      ...next.configs.recommended.rules,
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "no-async-promise-executor": "error",
      "no-dupe-else-if": "error",
      "no-fallthrough": "error",
      "no-unsafe-finally": "error",
      "no-unsafe-optional-chaining": "error",
      "no-unreachable": "error",
      "no-constant-binary-expression": "error"
    }
  }
];
