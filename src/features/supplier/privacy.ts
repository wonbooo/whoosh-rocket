// 持久化、预览和模型输入都从同一份脱敏文本生成。
export function redactDescription(text: string) {
  return text
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[邮箱]')
    .replace(
      /(?:收货人|收件人|联系人|姓名|买家(?:账号)?|地址|电话|手机|订单号|快递单号)\s*[:：]?\s*[^，,。；;\n]+/g,
      '[已隐去]',
    )
    .replace(/(?:\+?86[- ]?)?(?:\d[ -]?){6,}\d[Xx]?/g, '[号码]')
    .replace(/https?:\/\/[^\s，。]+/g, '[链接]')
    .slice(0, 300);
}
