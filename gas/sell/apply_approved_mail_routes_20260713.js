/* 反映前期待値マップ(email_apply_preflight_61.csv + approved_mail_manifest_61.json から機械生成・手入力なし)
 * ドリフト検出用: 書込直前のlive現在値(件名/本文SHA)が下記と一致することを要求する。 */
var APPROVED_MAIL_EXPECTED_BEFORE_STATE = Object.freeze({
  "相続|初動中|未通電": Object.freeze({ row: 2, currentSubject: "不動産査定のご依頼について", currentBodySha: "419b41843d586e1a24c83e6db7fdc4f9493eb145ed78645632e1ff597fb13a26", approvedSubjectSha: "066e25d5ad9863d8d4efc8c1229b87fc5f3f0ea4bd79117f525a0e5e6c0e90c1", approvedBodySha: "419b41843d586e1a24c83e6db7fdc4f9493eb145ed78645632e1ff597fb13a26" }),
  "相続|初動中|通電済み": Object.freeze({ row: 3, currentSubject: "先ほどの不動産査定の件です", currentBodySha: "402a24c8ffc75662a318fe521c95961feae9a9a651e0b0669a70f5559859b645", approvedSubjectSha: "0ddc927bc9f0ece00ef8795ac82fb0d1112eecb19926e101c88e66144385f9b6", approvedBodySha: "402a24c8ffc75662a318fe521c95961feae9a9a651e0b0669a70f5559859b645" }),
  "相続|初動中|メール希望": Object.freeze({ row: 4, currentSubject: "不動産査定のご案内です", currentBodySha: "7ce5aef12f95028a1d4443a11e713b305463359306046873fa75de87fa9a73ec", approvedSubjectSha: "6e1ad2b26df07be5e5ccc015ee39914bc330117f4e34a16bde09e33222a41426", approvedBodySha: "7ce5aef12f95028a1d4443a11e713b305463359306046873fa75de87fa9a73ec" }),
  "相続|査定前追客|未通電": Object.freeze({ row: 5, currentSubject: "不動産査定の件でご連絡です", currentBodySha: "74d6e74cd73c56d2f34c25b53d4e986dcaa49cf09200cc1a8204d39bcc4a922d", approvedSubjectSha: "287ffaa91b979bd53630328a158c80fa02f8ab616fb9e542433d9ecff923c698", approvedBodySha: "74d6e74cd73c56d2f34c25b53d4e986dcaa49cf09200cc1a8204d39bcc4a922d" }),
  "相続|査定前追客|通電済み": Object.freeze({ row: 6, currentSubject: "不動産査定の進め方について", currentBodySha: "964d73c45bfab6f70bf66bf97e7488b3dbc227ac5bb4144d09a78c8f5640cfed", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "964d73c45bfab6f70bf66bf97e7488b3dbc227ac5bb4144d09a78c8f5640cfed" }),
  "相続|査定前追客|メール希望": Object.freeze({ row: 7, currentSubject: "不動産査定のご案内です", currentBodySha: "f134f3239223129ea94e5155d0ce83c786971eb7d50034d722c4b91a3e5251dd", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "f134f3239223129ea94e5155d0ce83c786971eb7d50034d722c4b91a3e5251dd" }),
  "相続|査定書送付後|未通電": Object.freeze({ row: 8, currentSubject: "査定書の内容について補足です", currentBodySha: "a082ccaee77ccf6a6c873d7d757f98591fabc37ca306d6da675596a349a580a2", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "a082ccaee77ccf6a6c873d7d757f98591fabc37ca306d6da675596a349a580a2" }),
  "相続|査定書送付後|通電済み": Object.freeze({ row: 9, currentSubject: "査定書の内容について補足です", currentBodySha: "17eb3d186e734f4dc3e72069ec3d1b8a17ec4b107fb804f1d8db4fcc24a867ec", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "17eb3d186e734f4dc3e72069ec3d1b8a17ec4b107fb804f1d8db4fcc24a867ec" }),
  "相続|査定書送付後|メール希望": Object.freeze({ row: 10, currentSubject: "査定書の内容について補足です", currentBodySha: "db779f66a250fa812b853a25149e0dcc6ff4e24f3804ebf6d14c16d38c7d4982", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "db779f66a250fa812b853a25149e0dcc6ff4e24f3804ebf6d14c16d38c7d4982" }),
  "相続|長期追客|未通電": Object.freeze({ row: 11, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "caeec38aed7ad776a99622e4aa6251f980910428c107bb783c88a932845c132d", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "caeec38aed7ad776a99622e4aa6251f980910428c107bb783c88a932845c132d" }),
  "相続|長期追客|通電済み": Object.freeze({ row: 12, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "3eaf2718dd7aec6216ba888e72389d805c71cffa7f21cc1776e2305b09135c86", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "3eaf2718dd7aec6216ba888e72389d805c71cffa7f21cc1776e2305b09135c86" }),
  "相続|長期追客|メール希望": Object.freeze({ row: 13, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "8af7bdf15f30ba4d243d4a372f89348982752438f10b499f2120586f17c6308d", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "8af7bdf15f30ba4d243d4a372f89348982752438f10b499f2120586f17c6308d" }),
  "離婚|初動中|未通電": Object.freeze({ row: 14, currentSubject: "不動産査定のご依頼について", currentBodySha: "a80281c358154c5f551406f388032b2b0d3adff76dc5b3a7526ea0511ac8ee9a", approvedSubjectSha: "066e25d5ad9863d8d4efc8c1229b87fc5f3f0ea4bd79117f525a0e5e6c0e90c1", approvedBodySha: "a80281c358154c5f551406f388032b2b0d3adff76dc5b3a7526ea0511ac8ee9a" }),
  "離婚|初動中|通電済み": Object.freeze({ row: 15, currentSubject: "先ほどの不動産査定の件です", currentBodySha: "ce755146201ff62350b09342eef30107a70568308fbda7ce5938013d5a2cbf79", approvedSubjectSha: "0ddc927bc9f0ece00ef8795ac82fb0d1112eecb19926e101c88e66144385f9b6", approvedBodySha: "ce755146201ff62350b09342eef30107a70568308fbda7ce5938013d5a2cbf79" }),
  "離婚|初動中|メール希望": Object.freeze({ row: 16, currentSubject: "不動産査定のご案内です", currentBodySha: "449b105a85663744ee54cb971dd0290e945c067b2725539f63044c96f19fc280", approvedSubjectSha: "6e1ad2b26df07be5e5ccc015ee39914bc330117f4e34a16bde09e33222a41426", approvedBodySha: "449b105a85663744ee54cb971dd0290e945c067b2725539f63044c96f19fc280" }),
  "離婚|査定前追客|未通電": Object.freeze({ row: 17, currentSubject: "不動産査定の件でご連絡です", currentBodySha: "b5a8b4473c2a5fc1bc2d17aa04ecda79297ec8aeb21561c7d2ae7b8c574a7707", approvedSubjectSha: "287ffaa91b979bd53630328a158c80fa02f8ab616fb9e542433d9ecff923c698", approvedBodySha: "b5a8b4473c2a5fc1bc2d17aa04ecda79297ec8aeb21561c7d2ae7b8c574a7707" }),
  "離婚|査定前追客|通電済み": Object.freeze({ row: 18, currentSubject: "不動産査定の進め方について", currentBodySha: "9e1dd607e9fdd58816b33cf0890b619d0aaa3a5db7cd4938be907e2d9410e4e9", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "9e1dd607e9fdd58816b33cf0890b619d0aaa3a5db7cd4938be907e2d9410e4e9" }),
  "離婚|査定前追客|メール希望": Object.freeze({ row: 19, currentSubject: "不動産査定のご案内です", currentBodySha: "928e49702ae6be3b1109e6b8ec821341074ef5f3e1794c423cde77783bd82bab", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "928e49702ae6be3b1109e6b8ec821341074ef5f3e1794c423cde77783bd82bab" }),
  "離婚|査定書送付後|未通電": Object.freeze({ row: 20, currentSubject: "査定書の内容について補足です", currentBodySha: "b1e9e37a930be7d85f8502a34c560cd30e3e19813c6614095a2d5dba7eb057dc", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "b1e9e37a930be7d85f8502a34c560cd30e3e19813c6614095a2d5dba7eb057dc" }),
  "離婚|査定書送付後|通電済み": Object.freeze({ row: 21, currentSubject: "査定書の内容について補足です", currentBodySha: "68d6289ecd3a2e6712beae22c7de4195c9857419165ae7dbef997acd9c371241", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "68d6289ecd3a2e6712beae22c7de4195c9857419165ae7dbef997acd9c371241" }),
  "離婚|査定書送付後|メール希望": Object.freeze({ row: 22, currentSubject: "査定書の内容について補足です", currentBodySha: "db653fe28f1be1425e89c367aafe67ebdffb232e966644908117f23cf73e89f3", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "db653fe28f1be1425e89c367aafe67ebdffb232e966644908117f23cf73e89f3" }),
  "離婚|長期追客|未通電": Object.freeze({ row: 23, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "93f62c261b974cbefb5b26cc8e4a8814af838152dd74181044e71f55772dbc31", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "93f62c261b974cbefb5b26cc8e4a8814af838152dd74181044e71f55772dbc31" }),
  "離婚|長期追客|通電済み": Object.freeze({ row: 24, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "52326c4fd3cd4574b7e410addebd4a7e2af6b1b168f8728b1d5482623e571c6f", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "52326c4fd3cd4574b7e410addebd4a7e2af6b1b168f8728b1d5482623e571c6f" }),
  "離婚|長期追客|メール希望": Object.freeze({ row: 25, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "f292847dfb6704dc0f42a100a7e5a55f55a50065132a995c8d8e17ec6e0e7fd9", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "f292847dfb6704dc0f42a100a7e5a55f55a50065132a995c8d8e17ec6e0e7fd9" }),
  "空き家|初動中|未通電": Object.freeze({ row: 26, currentSubject: "不動産査定のご依頼について", currentBodySha: "4b7161a1c2b4141c0e1747a1b98276bfa712dbcd3f9405bb36ac5dcb6fc9633c", approvedSubjectSha: "066e25d5ad9863d8d4efc8c1229b87fc5f3f0ea4bd79117f525a0e5e6c0e90c1", approvedBodySha: "4b7161a1c2b4141c0e1747a1b98276bfa712dbcd3f9405bb36ac5dcb6fc9633c" }),
  "空き家|初動中|通電済み": Object.freeze({ row: 27, currentSubject: "先ほどの不動産査定の件です", currentBodySha: "309443845088e47baf5e2aabadf5a198b84cb883d7739ecd1ad15f332f81c6bc", approvedSubjectSha: "0ddc927bc9f0ece00ef8795ac82fb0d1112eecb19926e101c88e66144385f9b6", approvedBodySha: "309443845088e47baf5e2aabadf5a198b84cb883d7739ecd1ad15f332f81c6bc" }),
  "空き家|初動中|メール希望": Object.freeze({ row: 28, currentSubject: "不動産査定のご案内です", currentBodySha: "7b8f18a74ae02c8c888eff232aacac1578d9195ec80756dca5bfa05507f244b5", approvedSubjectSha: "6e1ad2b26df07be5e5ccc015ee39914bc330117f4e34a16bde09e33222a41426", approvedBodySha: "7b8f18a74ae02c8c888eff232aacac1578d9195ec80756dca5bfa05507f244b5" }),
  "空き家|査定前追客|未通電": Object.freeze({ row: 29, currentSubject: "不動産査定の件でご連絡です", currentBodySha: "2bfe533997a8e7bde97ca63b7b7ef7c86c109df6a27ebdd2141e37fcc626ce67", approvedSubjectSha: "287ffaa91b979bd53630328a158c80fa02f8ab616fb9e542433d9ecff923c698", approvedBodySha: "2bfe533997a8e7bde97ca63b7b7ef7c86c109df6a27ebdd2141e37fcc626ce67" }),
  "空き家|査定前追客|通電済み": Object.freeze({ row: 30, currentSubject: "不動産査定の進め方について", currentBodySha: "d1a4634faefffbaa7a7a9d9419197e347e47992b4fdf0af73251a246d746315b", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "d1a4634faefffbaa7a7a9d9419197e347e47992b4fdf0af73251a246d746315b" }),
  "空き家|査定前追客|メール希望": Object.freeze({ row: 31, currentSubject: "不動産査定のご案内です", currentBodySha: "43834b03703c4630db3e4ed04a6bbe1b00b824f140f2a7ca3647a3c1daa46633", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "43834b03703c4630db3e4ed04a6bbe1b00b824f140f2a7ca3647a3c1daa46633" }),
  "空き家|査定書送付後|未通電": Object.freeze({ row: 32, currentSubject: "査定書の内容について補足です", currentBodySha: "2d2ffe4ba201407341c881d489e9edb8946b60bf50691a768041ec73e6f378ca", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "2d2ffe4ba201407341c881d489e9edb8946b60bf50691a768041ec73e6f378ca" }),
  "空き家|査定書送付後|通電済み": Object.freeze({ row: 33, currentSubject: "査定書の内容について補足です", currentBodySha: "bab9313d54ed67b9e37c3d30f87044472abca5f04911f571af70c3e1628733f2", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "bab9313d54ed67b9e37c3d30f87044472abca5f04911f571af70c3e1628733f2" }),
  "空き家|査定書送付後|メール希望": Object.freeze({ row: 34, currentSubject: "査定書の内容について補足です", currentBodySha: "7fc564cc3b303d7577398b7c057ba4a60c060b15a551628e2062fee57cf8fce0", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "7fc564cc3b303d7577398b7c057ba4a60c060b15a551628e2062fee57cf8fce0" }),
  "空き家|長期追客|未通電": Object.freeze({ row: 35, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "5c6e40e4c121fa9da11c606fcd8c4b901b687bcc24dd9e0a41859e86254d6361", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "5c6e40e4c121fa9da11c606fcd8c4b901b687bcc24dd9e0a41859e86254d6361" }),
  "空き家|長期追客|通電済み": Object.freeze({ row: 36, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "ad53f8d0cce050e13d64b51bdd0a2501c0f73585fecd5695af54fb5fef53f204", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "ad53f8d0cce050e13d64b51bdd0a2501c0f73585fecd5695af54fb5fef53f204" }),
  "空き家|長期追客|メール希望": Object.freeze({ row: 37, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "ce11a6f57911f6aeff94eaba4a8f5e326d7adb3325dea5cf72b8c200c7222ebe", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "ce11a6f57911f6aeff94eaba4a8f5e326d7adb3325dea5cf72b8c200c7222ebe" }),
  "住み替え・居住中|初動中|未通電": Object.freeze({ row: 38, currentSubject: "不動産査定のご依頼について", currentBodySha: "8406c670f7f8db284085a1536c673f663234a350b8798b8b00fb3b232de63372", approvedSubjectSha: "066e25d5ad9863d8d4efc8c1229b87fc5f3f0ea4bd79117f525a0e5e6c0e90c1", approvedBodySha: "8406c670f7f8db284085a1536c673f663234a350b8798b8b00fb3b232de63372" }),
  "住み替え・居住中|初動中|通電済み": Object.freeze({ row: 39, currentSubject: "先ほどの不動産査定の件です", currentBodySha: "6a77ef4f57f349b6e8c5ccc1962a297acd777cc869041e3b04f7b2913690f501", approvedSubjectSha: "0ddc927bc9f0ece00ef8795ac82fb0d1112eecb19926e101c88e66144385f9b6", approvedBodySha: "6a77ef4f57f349b6e8c5ccc1962a297acd777cc869041e3b04f7b2913690f501" }),
  "住み替え・居住中|初動中|メール希望": Object.freeze({ row: 40, currentSubject: "不動産査定のご案内です", currentBodySha: "f73144f28d784f7e5516ece03e6404cdc196357d3e07a089d0af7de55a441685", approvedSubjectSha: "6e1ad2b26df07be5e5ccc015ee39914bc330117f4e34a16bde09e33222a41426", approvedBodySha: "f73144f28d784f7e5516ece03e6404cdc196357d3e07a089d0af7de55a441685" }),
  "住み替え・居住中|査定前追客|未通電": Object.freeze({ row: 41, currentSubject: "不動産査定の件でご連絡です", currentBodySha: "07ffd45f529697b7cb06422cebb66cb438d058834788ce0307c63770bc1ca04e", approvedSubjectSha: "287ffaa91b979bd53630328a158c80fa02f8ab616fb9e542433d9ecff923c698", approvedBodySha: "07ffd45f529697b7cb06422cebb66cb438d058834788ce0307c63770bc1ca04e" }),
  "住み替え・居住中|査定前追客|通電済み": Object.freeze({ row: 42, currentSubject: "不動産査定の進め方について", currentBodySha: "30f30acac2d6e5fad2b51cd10557e0fa393922701c68202d6808ea4d84612927", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "30f30acac2d6e5fad2b51cd10557e0fa393922701c68202d6808ea4d84612927" }),
  "住み替え・居住中|査定前追客|メール希望": Object.freeze({ row: 43, currentSubject: "不動産査定のご案内です", currentBodySha: "2aa67f73b1e30cb3a0fa73e11082d311896711caa7a65ab9ee9edf2099587fce", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "2aa67f73b1e30cb3a0fa73e11082d311896711caa7a65ab9ee9edf2099587fce" }),
  "住み替え・居住中|査定書送付後|未通電": Object.freeze({ row: 44, currentSubject: "査定書の内容について補足です", currentBodySha: "000b4b5c5b19ef2e35f179754f82190e638a8de6bee4abda9691874e8b46b8c0", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "000b4b5c5b19ef2e35f179754f82190e638a8de6bee4abda9691874e8b46b8c0" }),
  "住み替え・居住中|査定書送付後|通電済み": Object.freeze({ row: 45, currentSubject: "査定書の内容について補足です", currentBodySha: "95d1b2268a21104d001f37151bb680ab4c9f231f9a48c7929674f61d1eb72b1c", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "95d1b2268a21104d001f37151bb680ab4c9f231f9a48c7929674f61d1eb72b1c" }),
  "住み替え・居住中|査定書送付後|メール希望": Object.freeze({ row: 46, currentSubject: "査定書の内容について補足です", currentBodySha: "b6693989720b5bff0e23bdf8704d7a761a351a256958e65cf9e276ef9a245b54", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "b6693989720b5bff0e23bdf8704d7a761a351a256958e65cf9e276ef9a245b54" }),
  "住み替え・居住中|長期追客|未通電": Object.freeze({ row: 47, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "651e7f9966dde561fbfa243f7622f189975735e9b4852d0c81c75a92d2699e1f", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "651e7f9966dde561fbfa243f7622f189975735e9b4852d0c81c75a92d2699e1f" }),
  "住み替え・居住中|長期追客|通電済み": Object.freeze({ row: 48, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "d7f40e2b03278316929db23cbdfeff0b363677498db52fb99569e6e690ed1e8c", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "d7f40e2b03278316929db23cbdfeff0b363677498db52fb99569e6e690ed1e8c" }),
  "住み替え・居住中|長期追客|メール希望": Object.freeze({ row: 49, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "6fdc2a4a211c3c5d45303da267b131b2d9e77d153fd6f034526b43c78e046a6d", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "6fdc2a4a211c3c5d45303da267b131b2d9e77d153fd6f034526b43c78e046a6d" }),
  "価格だけ・理由不明|初動中|未通電": Object.freeze({ row: 50, currentSubject: "不動産査定のご依頼について", currentBodySha: "5cd154ea15d3ea03a03885877f1a13bc28fac3a3d4f0c9f8d9a2a6bef00f61e2", approvedSubjectSha: "066e25d5ad9863d8d4efc8c1229b87fc5f3f0ea4bd79117f525a0e5e6c0e90c1", approvedBodySha: "5cd154ea15d3ea03a03885877f1a13bc28fac3a3d4f0c9f8d9a2a6bef00f61e2" }),
  "価格だけ・理由不明|初動中|通電済み": Object.freeze({ row: 51, currentSubject: "先ほどの不動産査定の件です", currentBodySha: "e0963b023a2f612add2540efc2cd355b871751c754a7aa9993647bfcfd8855a2", approvedSubjectSha: "0ddc927bc9f0ece00ef8795ac82fb0d1112eecb19926e101c88e66144385f9b6", approvedBodySha: "e0963b023a2f612add2540efc2cd355b871751c754a7aa9993647bfcfd8855a2" }),
  "価格だけ・理由不明|初動中|メール希望": Object.freeze({ row: 52, currentSubject: "不動産査定のご案内です", currentBodySha: "a7ab43d899fa4c4617c0132b061d7e4aabbffd53912c77cc61415854969c089e", approvedSubjectSha: "6e1ad2b26df07be5e5ccc015ee39914bc330117f4e34a16bde09e33222a41426", approvedBodySha: "a7ab43d899fa4c4617c0132b061d7e4aabbffd53912c77cc61415854969c089e" }),
  "価格だけ・理由不明|査定前追客|未通電": Object.freeze({ row: 53, currentSubject: "不動産査定の件でご連絡です", currentBodySha: "e67a86e264acd79f9889ae2e323a3a0749529503843dc1bed66bb0e1e666baa5", approvedSubjectSha: "287ffaa91b979bd53630328a158c80fa02f8ab616fb9e542433d9ecff923c698", approvedBodySha: "e67a86e264acd79f9889ae2e323a3a0749529503843dc1bed66bb0e1e666baa5" }),
  "価格だけ・理由不明|査定前追客|通電済み": Object.freeze({ row: 54, currentSubject: "不動産査定の進め方について", currentBodySha: "3a098f3ad3b8e03dc24e21b9cb9f2e151691b30c6bee8c20d7b548b8ae703cdf", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "3a098f3ad3b8e03dc24e21b9cb9f2e151691b30c6bee8c20d7b548b8ae703cdf" }),
  "価格だけ・理由不明|査定前追客|メール希望": Object.freeze({ row: 55, currentSubject: "不動産査定のご案内です", currentBodySha: "096b5260015bcab1fef3c999b269e7678bcce3a35b52a7e22e3f44f4ff5c16f5", approvedSubjectSha: "e64032512f5fe852d69b5195eabde6b224d5580c0d983a2aba335e3212bc23f1", approvedBodySha: "096b5260015bcab1fef3c999b269e7678bcce3a35b52a7e22e3f44f4ff5c16f5" }),
  "価格だけ・理由不明|査定書送付後|未通電": Object.freeze({ row: 56, currentSubject: "査定書の内容について補足です", currentBodySha: "83f9ae6cb36d3ef5aab094c0bba237da7bbf4ff30a3e9aee8d55c9b71ba54e27", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "83f9ae6cb36d3ef5aab094c0bba237da7bbf4ff30a3e9aee8d55c9b71ba54e27" }),
  "価格だけ・理由不明|査定書送付後|通電済み": Object.freeze({ row: 57, currentSubject: "査定書の内容について補足です", currentBodySha: "1c003a81c240447a32755ee9f68ed2bbe0463ffa83fefb069091da7f68ff8c26", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "1c003a81c240447a32755ee9f68ed2bbe0463ffa83fefb069091da7f68ff8c26" }),
  "価格だけ・理由不明|査定書送付後|メール希望": Object.freeze({ row: 58, currentSubject: "査定書の内容について補足です", currentBodySha: "31494dab7b8bf18c521cc80d8c0c03f53cd04bd7cae81d50cb37b9a9c26ceb0f", approvedSubjectSha: "001e6364f4a86f775850bb993f4e193aee3befe94a262835b17e9e808a8eeb9d", approvedBodySha: "31494dab7b8bf18c521cc80d8c0c03f53cd04bd7cae81d50cb37b9a9c26ceb0f" }),
  "価格だけ・理由不明|長期追客|未通電": Object.freeze({ row: 59, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "177e6aea196ec00cc7b187c7f29dccf9e2c6c123f27a1f0e2e9f03bf0eb3463f", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "177e6aea196ec00cc7b187c7f29dccf9e2c6c123f27a1f0e2e9f03bf0eb3463f" }),
  "価格だけ・理由不明|長期追客|通電済み": Object.freeze({ row: 60, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "b3fd04240a0a38462eb1fb475f0068caf07c593492aaa57347a46ea000158615", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "b3fd04240a0a38462eb1fb475f0068caf07c593492aaa57347a46ea000158615" }),
  "価格だけ・理由不明|長期追客|メール希望": Object.freeze({ row: 61, currentSubject: "以前ご相談いただいた査定の件です", currentBodySha: "3324e30199e5dc3b3299ad9da542cd2271d63d5749fe0cac9beabaa34d4763c7", approvedSubjectSha: "4c563e4f55a47a207b1ce1ec147029c3929294fb2446f37f9c625a7cdb71413d", approvedBodySha: "3324e30199e5dc3b3299ad9da542cd2271d63d5749fe0cac9beabaa34d4763c7" }),
  "番号誤り|共通|メール": Object.freeze({ row: 62, currentSubject: "お電話番号確認のお願い（不動産査定の件）", currentBodySha: "275b4f204b35b65767ccabafaa619e008400967a55b70c559f20fda3b1e45412", approvedSubjectSha: "a5afb2663e7ad38d392dc083ca2c97d0a1da80388f1b9ed8dede12768de5b2e3", approvedBodySha: "275b4f204b35b65767ccabafaa619e008400967a55b70c559f20fda3b1e45412" })
});

/* ============================================================
 * apply_approved_mail_routes_20260713.js — 承認済み61件を09のF/G列へ安全反映
 *   - diagnoseApprovedMailRoutesBeforeApply_20260713: 読み取り専用診断
 *   - runApplyApprovedMailRoutes_20260713: DocumentLock+事前再診断+バックアップ+一括書込(F2:G62)+事後検証+ロールバック+結果ログ
 *   承認済み件名/本文は APPROVED_MAIL_ROUTE_CONTENT(単一源)を参照。ドリフト検出は APPROVED_MAIL_EXPECTED_BEFORE_STATE。
 *   F(6)/G(7)のみ書込。A〜E・H以降・行数/順/数式/検証/書式は不変。SMS・他シート・トリガー・メニュー不変。
 * ========================================================== */
var AMR_SHEET_20260713 = '09_ルート別メール正本';
var AMR_MANIFEST_SHA_20260713 = 'bdda55eace83deb759558af41c31d672a612b54ba11cc5aabc2f58d5f945640c';
var AMR_FIRST_ROW_20260713 = 2;
var AMR_ROWS_20260713 = 61;   // 行2..62

// Node互換 SHA-256 hex(UTF-8・改行非正規化)
function amrSha256Hex_20260713_(value){
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(value == null ? '' : value), Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < raw.length; i++){ var b = (raw[i] & 0xFF).toString(16); hex += (b.length < 2 ? '0' : '') + b; }
  return hex;
}
function amrUniqueName_20260713_(ss, base){ var n = base, i = 1; while (ss.getSheetByName(n)){ i++; n = base + '_' + i; } return n; }

// 診断コア(読み取りのみ・書込一切なし)
function amrDiagnoseCore_20260713_(sh9){
  var errs = [];
  var out = { ok:false, applyCount:0, subjChange:0, bodyChange:0, drift:0, errors:errs };
  if (typeof APPROVED_MAIL_ROUTE_CONTENT === 'undefined'){ errs.push('APPROVED_MAIL_ROUTE_CONTENT未定義(コードpush確認)'); return out; }
  if (typeof APPROVED_MAIL_EXPECTED_BEFORE_STATE === 'undefined'){ errs.push('APPROVED_MAIL_EXPECTED_BEFORE_STATE未定義'); return out; }
  var apKeys = Object.keys(APPROVED_MAIL_ROUTE_CONTENT);
  var beKeys = Object.keys(APPROVED_MAIL_EXPECTED_BEFORE_STATE);
  if (apKeys.length !== 61) errs.push('承認済みルート数' + apKeys.length + '(期待61)');
  if (beKeys.length !== 61) errs.push('期待前状態ルート数' + beKeys.length + '(期待61)');
  var lastRow = sh9.getLastRow();
  var lastCol = sh9.getLastColumn(); if (lastCol < 8) lastCol = 8;
  var data = sh9.getRange(1, 1, lastRow, lastCol).getValues();
  var liveRows = [];
  for (var r = 2; r <= lastRow; r++){
    var key = String(data[r-1][0] == null ? '' : data[r-1][0]).trim();
    if (key === '') continue;
    liveRows.push({ row:r, key:key, subj:String(data[r-1][5]==null?'':data[r-1][5]), body:String(data[r-1][6]==null?'':data[r-1][6]) });
  }
  if (liveRows.length !== 61) errs.push('liveルート数' + liveRows.length + '(期待61)');
  var seen = {}; var dup = [];
  liveRows.forEach(function(x){ if (seen[x.key]) dup.push(x.key); seen[x.key] = 1; });
  if (dup.length) errs.push('重複キー: ' + dup.join(','));
  liveRows.forEach(function(x){
    var be = APPROVED_MAIL_EXPECTED_BEFORE_STATE[x.key];
    var ap = APPROVED_MAIL_ROUTE_CONTENT[x.key];
    if (!ap){ errs.push('想定外キー(承認済みに無い): ' + x.key); return; }
    if (!be){ errs.push('想定外キー(期待前状態に無い): ' + x.key); return; }
    if (x.row !== be.row) errs.push('行番号ずれ[' + x.key + '] live' + x.row + '/期待' + be.row);
    if (x.subj !== be.currentSubject){ errs.push('件名ドリフト[' + x.key + ']'); out.drift++; }
    if (amrSha256Hex_20260713_(x.body) !== be.currentBodySha){ errs.push('本文SHAドリフト[' + x.key + ']'); out.drift++; }
    if (String(ap.subject).replace(/\s/g,'') === '') errs.push('承認済み件名空欄[' + x.key + ']');
    if (String(ap.body).replace(/\s/g,'') === '') errs.push('承認済み本文空欄[' + x.key + ']');
    var stripped = String(ap.body).replace(/\{顧客名\}|\{媒体\}|\{電話番号\}/g, '');
    if (/〇〇|\{[^}]+\}/.test(stripped)) errs.push('未定義PH[' + x.key + ']');
    if (/\{担当者\}/.test(ap.body)) errs.push('{担当者}残存[' + x.key + ']');
    if (/ハウステイト株式会社|ハウスドゥ 東寺西/.test(ap.body)) errs.push('署名残存[' + x.key + ']');
    if (x.subj !== ap.subject) out.subjChange++;
    if (x.body !== ap.body) out.bodyChange++;
  });
  apKeys.forEach(function(k){ if (!seen[k]) errs.push('ルートキー欠落(liveに無い): ' + k); });
  var wn = APPROVED_MAIL_ROUTE_CONTENT['番号誤り|共通|メール'];
  if (!wn || String(wn.body).indexOf('{電話番号}') < 0) errs.push('番号誤りに{電話番号}なし');
  out.applyCount = liveRows.length;
  out.ok = (errs.length === 0);
  return out;
}

// 公開: 読み取り専用診断(書込なし)
function diagnoseApprovedMailRoutesBeforeApply_20260713(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh9 = ss.getSheetByName(AMR_SHEET_20260713);
  if (!sh9){ Logger.log('診断NG: 09シートなし'); return { ok:false, applyCount:0, subjChange:0, bodyChange:0, drift:0, errors:['09シートなし'] }; }
  var d = amrDiagnoseCore_20260713_(sh9);
  Logger.log('[診断] ' + (d.ok ? 'OK' : 'NG') + ' / 反映可能' + d.applyCount + ' / 件名変更' + d.subjChange + ' / 本文変更' + d.bodyChange + ' / ドリフト' + d.drift + ' / エラー' + d.errors.length);
  for (var i = 0; i < Math.min(d.errors.length, 30); i++){ Logger.log('  - ' + d.errors[i]); }
  return d;
}

// 結果ログ(バックアップ作成後にのみ呼ぶ)
function amrWriteResultLog_20260713_(ss, stamp, bkName, diag, wrote, postErrs, rolledBack, rollbackOK, verdict, before, keysByRow, sh9){
  var name = amrUniqueName_20260713_(ss, '99_09メール承認済み反映結果_' + stamp);
  var out = ss.insertSheet(name);
  var subjMatch = 0, bodyMatch = 0, aeSame = 'OK', hSame = 'OK';
  if (wrote){
    var after = sh9.getRange(AMR_FIRST_ROW_20260713, 1, AMR_ROWS_20260713, 8).getValues();
    for (var k = 0; k < after.length; k++){
      var ap = APPROVED_MAIL_ROUTE_CONTENT[keysByRow[k]];
      if (ap && String(after[k][5]) === ap.subject) subjMatch++;
      if (ap && String(after[k][6]) === ap.body) bodyMatch++;
      for (var c = 0; c <= 4; c++){ if (String(after[k][c]) !== String(before[k][c])){ aeSame = 'NG'; break; } }
      if (String(after[k][7]) !== String(before[k][7])) hSame = 'NG';
    }
  }
  var rows = [
    ['09メール承認済み反映 結果', '実行日時', stamp, '判定', verdict],
    ['実行関数', 'runApplyApprovedMailRoutes_20260713', 'マニフェストSHA', AMR_MANIFEST_SHA_20260713],
    ['対象件数', String(diag.applyCount), '件名変更', String(diag.subjChange), '本文変更', String(diag.bodyChange)],
    ['書込範囲', 'F2:G62', 'バックアップ', bkName],
    ['事前検証', diag.ok ? 'OK' : 'NG', '事後検証', (postErrs.length ? ('NG(' + postErrs.length + ')') : 'OK')],
    ['ロールバック実施', rolledBack ? 'あり' : 'なし', 'ロールバック結果', rolledBack ? (rollbackOK ? '成功' : '失敗') : '(不要)'],
    ['live件名一致', subjMatch + '/61', 'live本文一致', bodyMatch + '/61'],
    ['A〜E不変', aeSame, 'H不変', hSame],
    ['エラー内容', postErrs.length ? postErrs.slice(0, 20).join(' / ') : 'なし']
  ];
  var maxW = 0; for (var i2 = 0; i2 < rows.length; i2++){ if (rows[i2].length > maxW) maxW = rows[i2].length; }
  var norm = rows.map(function(r){ var c = r.slice(); while (c.length < maxW) c.push(''); return c; });
  out.getRange(1, 1, norm.length, maxW).setValues(norm);
  try { out.getRange(1, 1, 1, maxW).setFontWeight('bold'); } catch (e) {}
  return name;
}

// 公開: 本番反映(DocumentLock・事前再診断・バックアップ・一括書込・事後検証・ロールバック・結果ログ)
function runApplyApprovedMailRoutes_20260713(){
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)){ Logger.log('反映NG: ロック取得失敗・書込0・バックアップ0・ログ0'); return { ok:false, verdict:'ロック取得失敗', wrote:false }; }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh9 = ss.getSheetByName(AMR_SHEET_20260713);
    if (!sh9){ Logger.log('反映NG: 09シートなし'); return { ok:false, verdict:'09シートなし', wrote:false }; }

    // 1) 事前再診断(同ロック内)。NGなら バックアップ/書込/ログ を作らず停止
    var d = amrDiagnoseCore_20260713_(sh9);
    if (!d.ok){ Logger.log('反映NG(事前検証): 書込前に停止。バックアップ/ログ未作成。エラー' + d.errors.length); return { ok:false, verdict:'事前検証NG', wrote:false, errors:d.errors }; }

    var lastRow = sh9.getLastRow();
    var before = sh9.getRange(AMR_FIRST_ROW_20260713, 1, AMR_ROWS_20260713, 8).getValues(); // A2:H62
    var keysByRow = before.map(function(r){ return String(r[0] == null ? '' : r[0]).trim(); });
    var fg = keysByRow.map(function(k){ var ap = APPROVED_MAIL_ROUTE_CONTENT[k]; return [ap.subject, ap.body]; });
    var origFG = before.map(function(r){ return [r[5], r[6]]; });

    // 2) バックアップ(事前OK後のみ)
    var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
    var bkName = amrUniqueName_20260713_(ss, '99_09メール承認済み反映前バックアップ_' + stamp);
    var bk = ss.insertSheet(bkName);
    var head = [
      ['元シート', AMR_SHEET_20260713, '実行日時', stamp, 'マニフェストSHA', AMR_MANIFEST_SHA_20260713, '実行関数', 'runApplyApprovedMailRoutes_20260713'],
      ['行', 'A_ルートキー', 'B', 'C', 'D', 'E', 'F_件名', 'G_本文', 'H', 'F件名SHA', 'G本文SHA']
    ];
    var body = [];
    for (var i = 0; i < before.length; i++){
      var r0 = before[i];
      body.push([AMR_FIRST_ROW_20260713 + i, r0[0], r0[1], r0[2], r0[3], r0[4], r0[5], r0[6], r0[7], amrSha256Hex_20260713_(r0[5]), amrSha256Hex_20260713_(r0[6])]);
    }
    var all = head.concat(body);
    var maxW = 0; for (var w0 = 0; w0 < all.length; w0++){ if (all[w0].length > maxW) maxW = all[w0].length; }
    var allN = all.map(function(x){ var c = x.slice(); while (c.length < maxW) c.push(''); return c; });
    bk.getRange(1, 1, allN.length, maxW).setValues(allN);
    SpreadsheetApp.flush();

    // バックアップ検証
    var bkData = bk.getRange(3, 1, before.length, 11).getValues();
    var bkOK = (bkData.length === before.length);
    for (var j = 0; j < before.length && bkOK; j++){
      if (String(bkData[j][1]) !== String(before[j][0])) bkOK = false;
      if (String(bkData[j][6]) !== String(before[j][5])) bkOK = false;
      if (String(bkData[j][7]) !== String(before[j][6])) bkOK = false;
      if (String(bkData[j][9]) !== amrSha256Hex_20260713_(before[j][5])) bkOK = false;
      if (String(bkData[j][10]) !== amrSha256Hex_20260713_(before[j][6])) bkOK = false;
    }
    if (!bkOK){ Logger.log('反映NG: バックアップ検証失敗・live未変更で停止'); return { ok:false, verdict:'バックアップ検証NG', wrote:false, backup:bkName }; }

    // 3) 一括書込 F2:G62 (1回のsetValues)
    var wrote = false, postErrs = [], rolledBack = false, rollbackOK = false;
    try {
      sh9.getRange(AMR_FIRST_ROW_20260713, 6, AMR_ROWS_20260713, 2).setValues(fg);
      wrote = true;
      SpreadsheetApp.flush();
    } catch (eW){ postErrs.push('書込例外: ' + (eW && eW.message ? eW.message : eW)); }

    // 4) 事後検証(再取得)
    if (wrote){
      var after = sh9.getRange(AMR_FIRST_ROW_20260713, 1, AMR_ROWS_20260713, 8).getValues();
      for (var k2 = 0; k2 < after.length; k2++){
        var ap2 = APPROVED_MAIL_ROUTE_CONTENT[keysByRow[k2]];
        if (String(after[k2][5]) !== ap2.subject) postErrs.push('F不一致行' + (AMR_FIRST_ROW_20260713 + k2));
        if (String(after[k2][6]) !== ap2.body) postErrs.push('G不一致行' + (AMR_FIRST_ROW_20260713 + k2));
        if (String(after[k2][0]) !== String(before[k2][0])) postErrs.push('A変化行' + (AMR_FIRST_ROW_20260713 + k2));
        for (var c2 = 1; c2 <= 4; c2++){ if (String(after[k2][c2]) !== String(before[k2][c2])){ postErrs.push('B〜E変化行' + (AMR_FIRST_ROW_20260713 + k2)); break; } }
        if (String(after[k2][7]) !== String(before[k2][7])) postErrs.push('H変化行' + (AMR_FIRST_ROW_20260713 + k2));
        var st2 = String(ap2.body).replace(/\{顧客名\}|\{媒体\}|\{電話番号\}/g, '');
        if (/〇〇|\{[^}]+\}/.test(st2)) postErrs.push('未定義PH行' + (AMR_FIRST_ROW_20260713 + k2));
        if (/\{担当者\}/.test(ap2.body)) postErrs.push('{担当者}行' + (AMR_FIRST_ROW_20260713 + k2));
      }
      if (sh9.getLastRow() !== lastRow) postErrs.push('行数変化');
      var wn2 = APPROVED_MAIL_ROUTE_CONTENT['番号誤り|共通|メール'];
      if (!wn2 || String(wn2.body).indexOf('{電話番号}') < 0) postErrs.push('番号誤り{電話番号}なし');
    }

    // 5) ロールバック(事後NGまたは書込例外)
    if (postErrs.length){
      rolledBack = true;
      try {
        sh9.getRange(AMR_FIRST_ROW_20260713, 6, AMR_ROWS_20260713, 2).setValues(origFG);
        SpreadsheetApp.flush();
        var chk = sh9.getRange(AMR_FIRST_ROW_20260713, 6, AMR_ROWS_20260713, 2).getValues();
        var mism = 0;
        for (var m = 0; m < chk.length; m++){ if (String(chk[m][0]) !== String(origFG[m][0]) || String(chk[m][1]) !== String(origFG[m][1])) mism++; }
        rollbackOK = (mism === 0);
      } catch (eR){ rollbackOK = false; postErrs.push('ロールバック例外: ' + (eR && eR.message ? eR.message : eR)); }
    }

    // 6) 結果ログ(バックアップ作成後は必ず残す)
    var verdict = (wrote && postErrs.length === 0) ? 'OK' : (rolledBack && rollbackOK ? 'NG・ロールバック完了' : '重大エラー・要手動復旧');
    amrWriteResultLog_20260713_(ss, stamp, bkName, d, wrote, postErrs, rolledBack, rollbackOK, verdict, before, keysByRow, sh9);
    Logger.log('[反映] ' + verdict + ' / バックアップ=' + bkName);
    return { ok:(verdict === 'OK'), verdict:verdict, wrote:wrote, backup:bkName, rolledBack:rolledBack, rollbackOK:rollbackOK, errors:postErrs };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

