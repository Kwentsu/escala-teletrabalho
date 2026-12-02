//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import '@testing-library/jest-dom';

// jsdom não implementa rolagem; a grade da escala rola até a semana atual
if (!Element.prototype.scrollTo) {
  Element.prototype.scrollTo = () => {};
}
