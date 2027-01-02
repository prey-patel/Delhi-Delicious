'use client';

import Script from 'next/script';
import React, { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { ROUTES } from '@/lib/routes/path';
import { submitContactInquiry } from './actions';
import PremiumButton from '@/components/ui/premium-button';
import LuxuryAlert from '@/components/ui/luxury-alert';

type ContactFormProps = {
  locale: string;
};

export default function ContactForm({ locale }: ContactFormProps) {
  const t = useTranslations('contact');
  const [isPending, startTransition] = useTransition();

  const sitekey=process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  const widget=React.useRef<HTMLDivElement>(null)
  const [ready,setReady]=useState(false)
  const [token,setToken]=useState('')
  const [attempt,setAttempt]=useState(0)

  // Form states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);

  // Status states
  const [success, setSuccess] = useState(false);
  const [errorState, setErrorState] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  React.useEffect(()=>{
    if(!ready||!widget.current||!sitekey||success)return
    const api=(window as any).turnstile
    const id=api.render(widget.current,{sitekey,action:'contact',callback:setToken,
      'expired-callback':()=>setToken(''),'error-callback':()=>{setToken('');setErrorState('challenge')}})
    return ()=>api.remove(id)
  },[sitekey,ready,attempt,success])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationErrors({});
    setErrorState(null);

    startTransition(async () => {
      const response = await submitContactInquiry(null, {
        name,
        email,
        phone,
        subject,
        message,
        consent,
        sourceLanguage: locale,
        turnstileToken:token||undefined,
      });
      if(sitekey){setToken('');setAttempt(n=>n+1)}

      if (response.success) {
        setSuccess(true);
        setName('');
        setEmail('');
        setPhone('');
        setSubject('');
        setMessage('');
        setConsent(false);
      } else if (response.errors) {
        setValidationErrors(response.errors);
        setErrorState('validation');
      } else if(response.error==='challenge'){setErrorState('challenge')} else if (response.error === 'rate-limit') {
        setErrorState('rate-limit');
      } else {
        setErrorState('server-error');
      }
    });
  };

  if (success) {
    return (
      <>
        <div className="text-center p-8 sm:p-12 space-y-6 bg-[#fff8ee] border border-[#eadfd6] rounded-2xl">
          <div className="w-16 h-16 rounded-full border border-primary/30 flex items-center justify-center text-primary bg-primary/5 mx-auto animate-pulse">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h3 className="text-2xl font-serif font-medium text-primary">{t('successTitle')}</h3>
          <p className="text-muted-foreground text-sm leading-relaxed max-w-md mx-auto">
            {t('successMessage')}
          </p>
          <div className="pt-4">
            <PremiumButton
              variant="outline"
              size="md"
              onClick={() => setSuccess(false)}
            >
              {locale === 'pl' ? 'Wyślij nową wiadomość' : 'Send another message'}
            </PremiumButton>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="space-y-6">
        <h3 className="font-serif font-medium text-center text-primary text-xl uppercase tracking-widest border-b border-primary/10 pb-4">
          {locale === 'pl' ? 'Napisz do nas' : 'Send a Message'}
        </h3>

        {/* Global Error Banner */}
        {errorState && errorState !== 'validation' && (
          <LuxuryAlert
            type="error"
            title={t('errorTitle')}
          >
            <p className="text-xs">
              {errorState === 'rate-limit' ? t('rateLimitError') : t('errorMessage')}
            </p>
          </LuxuryAlert>
        )}

        {errorState === 'validation' && (
          <LuxuryAlert
            type="warning"
            title={t('validationError')}
          >
            <p className="text-xs">
              {locale === 'pl' ? 'Proszę poprawić błędy w wyróżnionych polach.' : 'Please correct the highlighted fields.'}
            </p>
          </LuxuryAlert>
        )}

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {/* Name */}
          <div>
            <label htmlFor="name" className="block text-[10px] uppercase tracking-widest font-bold text-primary mb-1.5">
              {t('nameLabel')} <span className="text-red-500">*</span>
            </label>
            <input
              id="name"
              type="text"
              required
              disabled={isPending}
              placeholder={t('namePlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`w-full px-4 py-3 bg-white border rounded-xl text-sm text-[#271610] placeholder:text-[#826f62] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-all duration-300 ${
                validationErrors.name ? 'border-red-500 focus:border-red-500' : 'border-[#d9c8b9]'
              }`}
            />
            {validationErrors.name && (
              <span className="text-[10px] text-red-400 mt-1 block font-sans">{validationErrors.name}</span>
            )}
          </div>

          {/* Email */}
          <div>
            <label htmlFor="email" className="block text-[10px] uppercase tracking-widest font-bold text-primary mb-1.5">
              {t('emailLabel')} <span className="text-red-500">*</span>
            </label>
            <input
              id="email"
              type="email"
              required
              disabled={isPending}
              placeholder={t('emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`w-full px-4 py-3 bg-white border rounded-xl text-sm text-[#271610] placeholder:text-[#826f62] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-all duration-300 ${
                validationErrors.email ? 'border-red-500 focus:border-red-500' : 'border-[#d9c8b9]'
              }`}
            />
            {validationErrors.email && (
              <span className="text-[10px] text-red-400 mt-1 block font-sans">{validationErrors.email}</span>
            )}
          </div>

          {/* Phone */}
          <div>
            <label htmlFor="phone" className="block text-[10px] uppercase tracking-widest font-bold text-primary mb-1.5">
              {t('phoneLabel')}
            </label>
            <input
              id="phone"
              type="tel"
              disabled={isPending}
              placeholder={t('phonePlaceholder')}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={`w-full px-4 py-3 bg-white border border-[#d9c8b9] rounded-xl text-sm text-[#271610] placeholder:text-[#826f62] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-all duration-300`}
            />
          </div>

          {/* Subject */}
          <div>
            <label htmlFor="subject" className="block text-[10px] uppercase tracking-widest font-bold text-primary mb-1.5">
              {t('subjectLabel')} <span className="text-red-500">*</span>
            </label>
            <input
              id="subject"
              type="text"
              required
              disabled={isPending}
              placeholder={t('subjectPlaceholder')}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className={`w-full px-4 py-3 bg-white border rounded-xl text-sm text-[#271610] placeholder:text-[#826f62] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-all duration-300 ${
                validationErrors.subject ? 'border-red-500 focus:border-red-500' : 'border-[#d9c8b9]'
              }`}
            />
            {validationErrors.subject && (
              <span className="text-[10px] text-red-400 mt-1 block font-sans">{validationErrors.subject}</span>
            )}
          </div>

          {/* Message */}
          <div>
            <label htmlFor="message" className="block text-[10px] uppercase tracking-widest font-bold text-primary mb-1.5">
              {t('messageLabel')} <span className="text-red-500">*</span>
            </label>
            <textarea
              id="message"
              required
              rows={4}
              disabled={isPending}
              placeholder={t('messagePlaceholder')}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className={`w-full px-4 py-3 bg-white border rounded-xl text-sm text-[#271610] placeholder:text-[#826f62] focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-all duration-300 resize-none ${
                validationErrors.message ? 'border-red-500 focus:border-red-500' : 'border-[#d9c8b9]'
              }`}
            />
            {validationErrors.message && (
              <span className="text-[10px] text-red-400 mt-1 block font-sans">{validationErrors.message}</span>
            )}
          </div>

          {/* Consent Checkbox */}
          <div className="space-y-2">
            <div className="flex items-start space-x-3">
              <input
                id="consent"
                type="checkbox"
                disabled={isPending}
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className={`mt-1 focus:ring-primary h-4 w-4 text-primary accent-primary border-[#d9c8b9] bg-white rounded cursor-pointer ${
                  validationErrors.consent ? 'border-red-500 focus:border-red-500' : ''
                }`}
              />
              <label htmlFor="consent" className="text-[11px] text-muted-foreground leading-relaxed cursor-pointer font-sans select-none">
                {t('consentLabel')}{' '}
                <Link
                  href={ROUTES.privacy}
                  target="_blank"
                  className="text-primary hover:underline font-bold"
                >
                  {locale === 'pl' ? 'Polityka Prywatności' : 'Privacy Policy'}
                </Link>
              </label>
            </div>
            {validationErrors.consent && (
              <span className="text-[10px] text-red-400 block font-sans">{validationErrors.consent}</span>
            )}
          </div>


          {sitekey&&<><Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={()=>setReady(true)} onError={()=>setErrorState('challenge')}/><div ref={widget}/></>}
          {errorState==='challenge'&&<p role="alert">{locale==='pl'?'Weryfikacja nie powiodła się. Odśwież stronę.':'Verification failed. Please reload the page.'}</p>}
          {/* Submit Button */}
          <div className="pt-2">
            <PremiumButton
              type="submit"
              variant="primary"
              size="md"
              className="w-full bg-[#ff962f] border-none text-[#271610] font-extrabold uppercase tracking-widest text-xs py-4 min-h-[46px] rounded-full"
              disabled={isPending||Boolean(sitekey&&!token)}
            >
              {isPending ? t('submittingButton') : t('submitButton')}
            </PremiumButton>
          </div>
        </form>
      </div>
    </>
  );
}
