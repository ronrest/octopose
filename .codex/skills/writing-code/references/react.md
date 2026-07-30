# Code Conventions for React

Conventions to apply to all typescript code.

- Components
    - Keep individual components simple.
    - Ideally one component per file (although its ok to have more per file as long as the components are simple, and they are tighlty coupled).
    - Ideally, break up long, complex, multi-part components into separate components, and files.
    - If a component has several subcomponents, that will never really ever be used in any other component, then bundle them all up in a single directory. Give that directory a meaningful name, perhaps same name as the main component.
