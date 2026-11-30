import React from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { useInView } from "react-intersection-observer";
import flash from "../assets/flash.svg";
import innerglow from "../assets/footerglow.webp";
import Logo from "../assets/QueenAritCircleLogo.webp";
import eventsglow from "../assets/eventsbg.webp";
import mobileglow from "../assets/mobilesideglow.webp";
import desktopline from "../assets/desktopline.webp";
import mobileline from "../assets/mobileline.webp";
import centerglow from "../assets/centerglow.svg";
import buildinpublic from "../assets/buildinpublic.png";
import RulesFooter from "../components/RulesFooter";
import Challenge from "../components/Challenge";
import techpathways from "../assets/techpathways.png";
import queenarit from "../assets/queenarit.webp";
import designsyndicate from "../assets/designsyndicate.png";
import impact_drivenresume from "../assets/impact_drivenresume.png";
import positioning from "../assets/positioning.png";
import ChallengeCards from "../components/ChallengeCards";

export default function Challenges() {
  const heading = "Upcoming".split(" ");
  const challenge = "Circle Challenges".split(" ");

  const challenges = [
    {
      img: buildinpublic,
      title: "Build In Public",
      subtext: "From Silent Work to Visible Impact",
      hostimg: queenarit,
      hostname: "Queen Arit",
      description:
        "A focused sprint that teaches you how to share your process strategically, grow your personal brand, and position yourself for meaningful opportunities.",
      link: "https://nas.io/queenaritcircle/challenges/build-in-public",
    },
  ];

  const cardVariants = {
    hidden: { opacity: 0, y: 40 },
    visible: (i) => ({
      opacity: 1,
      y: 0,
      transition: { delay: 0.6 + i * 0.25, duration: 0.6, ease: "easeOut" },
    }),
  };

  const { ref, inView } = useInView({
    threshold: 0.2,
    triggerOnce: true,
  });

  return (
    <div className="relative bg-[#0E0E0E] overflow-hidden">
      {/* Center Glow Behind Header */}
      <img
        src={centerglow}
        alt=""
        className="mobile:max-lg:hidden absolute top-0 left-1/2 -translate-x-1/2 w-[900px] pointer-events-none select-none"
      />

      <img
        className="absolute lg:hidden top-5 w-full h-[800px] object-cover"
        src={innerglow}
        alt="Glow"
      />

      {/* Header */}
      <header className="relative z-10 bg-transparent text-[#BBBABA] px-5 md:px-10 pt-4 mobile:max-lg:mb-24 mb-10">
        <div className="flex justify-between items-center">
          <Link to="/">
            <img className="h-16" src={Logo} alt="logo" />
          </Link>

          <div className="flex gap-7 xl:gap-10 text-sm lg:text-[15px] xl:text-[19px] items-center tracking-wide">
            <button
              onClick={() =>
                (window.location.href = "https://queenaritcircle.substack.com")
              }
              className="bg-[#fc4f7b] hover:shadow-[0_0_7px_#FF4F76] cursor-pointer hoverEffect transition text-white xl:text-[20px] flex justify-center tracking-wide py-2 xl:pt-3 xl:pb-4 px-7 rounded-full font-semibold hover:opacity-90"
            >
              Join it's Free
            </button>
          </div>
        </div>
      </header>

      <div className="flex justify-center relative mobile:max-lg:mb-16">
        {/* LEFT bubbles */}
        <div className="absolute left-40 mobile:max-lg:left-2 top-10 mobile:max-lg:-top-10 pointer-events-none sm:flex sm:flex-col sm:items-center sm:gap-64 z-10">
          <motion.div
            className="h-16 mobile:max-lg:h-[50px] w-16 mobile:max-lg:w-[50px] rounded-full"
            style={{
              background:
                "linear-gradient(180deg, #EFE3E6 0%, #DF496A 66%, #BF435E 100%)",
            }}
            animate={{ y: [0, -20, 0] }}
            transition={{
              duration: 1.9,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0,
            }}
          />

          <motion.div
            className="h-10 mobile:max-lg:h-9 w-10 mobile:max-lg:w-9 rounded-full self-start -ml-10 mobile:max-lg:ml-0 mobile:max-lg:mt-[360px]"
            style={{
              background:
                "linear-gradient(180deg, #EFE3E6 0%, #DF496A 66%, #BF435E 100%)",
            }}
            animate={{ y: [0, -20, 0] }}
            transition={{
              duration: 2.6,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.3,
            }}
          />
        </div>

        {/* Center Content */}
        <div className="text-center flex flex-col items-center mx-4">
          <div className="p-[1px] border border-[#fc4f7b] rounded-full w-fit mx-auto mt-1 md:mt-10 hover:shadow-[0_0_8px_#FF4F76] cursor-pointer transition">
            <div className="rounded-full flex justify-center items-center gap-2 px-4 py-2">
              <img src={flash} alt="lightening img" className="h-[22px]" />
              <p className="text-white text-[16px]">Level Up</p>
            </div>
          </div>

          <motion.p
            className="text-[#E3E3E3] text-[38px] xsm:max-lg:text-5xl lg:text-[55px] xl:text-[80px] font-semibold tracking-wide flex-wrap justify-center mt-3"
            initial="hidden"
            animate="visible"
            variants={{
              hidden: {},
              visible: {
                transition: { staggerChildren: 0.06, delayChildren: 0.3 },
              },
            }}
          >
            {heading.map((word, i) => (
              <motion.span
                key={i}
                variants={{
                  hidden: { opacity: 0, y: 25 },
                  visible: { opacity: 1, y: 0 },
                }}
                transition={{ duration: 0.5, ease: [0.25, 1, 0.5, 1] }}
                style={{ willChange: "transform, opacity" }}
                className="mr-2"
              >
                {word}
              </motion.span>
            ))}
          </motion.p>

          <motion.p
            className="text-[#E3E3E3] mt-2 text-[38px] xsm:max-lg:text-5xl lg:text-[55px] xl:text-[80px] font-semibold tracking-wide flex-wrap justify-center"
            initial="hidden"
            animate="visible"
            variants={{
              hidden: {},
              visible: {
                transition: { staggerChildren: 0.08, delayChildren: 0.5 },
              },
            }}
          >
            {challenge.map((word, i) => (
              <motion.span
                key={i}
                variants={{
                  hidden: { opacity: 0, y: 25 },
                  visible: { opacity: 1, y: 0 },
                }}
                transition={{ duration: 0.5, ease: [0.25, 1, 0.5, 1] }}
                style={{ willChange: "transform, opacity" }}
                className="mr-2"
              >
                {word}
              </motion.span>
            ))}
          </motion.p>

          <motion.p
            className="text-[#CECECE] text-lg lg:text-[18px] max-w-[550px] mx-auto mt-6 leading-8"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 1, ease: [0.25, 1, 0.5, 1] }}
            style={{ willChange: "transform, opacity" }}
          >
            Our Challenges raise you to the next level in your Tech Career
          </motion.p>
        </div>

        {/* RIGHT bubbles */}
        <div className="absolute right-40 mobile:max-lg:-right-0 top-10 mobile:max-lg:-top-10 pointer-events-none sm:flex sm:flex-col sm:items-center sm:gap-64 z-10">
          <motion.div
            className="h-10 mobile:max-lg:h-9 w-10 mobile:max-lg:w-9 rounded-full"
            style={{
              background:
                "linear-gradient(180deg, #EFE3E6 0%, #DF496A 66%, #BF435E 100%)",
            }}
            animate={{ y: [0, -18, 0] }}
            transition={{
              duration: 2.1,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.6,
            }}
          />

          <motion.div
            className="h-16 w-16 mobile:max-lg:h-[50px] mobile:max-lg:w-[50px] rounded-full self-start -mr-10 mobile:max-lg:mr-2 mobile:max-lg:mt-[375px]"
            style={{
              background:
                "linear-gradient(180deg, #EFE3E6 0%, #DF496A 66%, #BF435E 100%)",
            }}
            animate={{ y: [0, -20, 0] }}
            transition={{
              duration: 3,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 1,
            }}
          />
        </div>
      </div>

      <div className="h-[10pc] flex justify-center text-white text-[37px] lg:text-6xl relative mobile:max-xxm:mb-10 top-[150px] lg:top-[220px] z-20">
        Previous Challenges
      </div>

      <div>
        <Challenge />
      </div>

      <div className="relative pt-10 xl:pt-20 h-[800px] xl:h-[870px] lg:max-xl:h-[790px] w-full overflow-hidden">
        {/* Background Layers */}
        <div
          className="mobile:max-lg:hidden absolute inset-0 
               bg-no-repeat bg-center bg-cover 
              pointer-events-none z-0"
          style={{ backgroundImage: `url(${eventsglow})` }}
        />

        <div
          className="lg:hidden absolute inset-0 
               bg-no-repeat bg-center bg-cover 
               pointer-events-none z-0"
          style={{ backgroundImage: `url(${mobileglow})` }}
        />

        <div
          className="mobile:max-ssm:hidden lg:hidden absolute bottom-0 left-0 
               h-[300px] w-full 
               bg-no-repeat translate-y-32 mb-14 
               bg-center bg-cover pointer-events-none z-0"
          style={{ backgroundImage: `url(${desktopline})` }}
        />

        <div
          className="ssm:hidden absolute bottom-0 left-0 
               h-[220px] w-full 
               bg-no-repeat translate-y-11 mb-10
               bg-center bg-cover pointer-events-none z-0"
          style={{ backgroundImage: `url(${mobileline})` }}
        />

        <div>
          <p className="text-white text-[37px] lg:text-6xl">
            Upcoming Challenges
          </p>
        </div>

        {/* Foreground Content */}
        <div
          ref={ref}
          className="relative z-20 flex max-w-[400px] mx-auto justify-center 
               items-center
               mt-7 lg:mt-[45px]
               mobile:max-ssm:gap-6 
               ssm:max-blg:gap-[14px] blg:max-xl:gap-4 xl:gap-5"
        >
          {challenges.map((challenge, i) => (
            <motion.div
              key={i}
              variants={cardVariants}
              initial="hidden"
              animate={inView ? "visible" : "hidden"}
              custom={i}
              className="flex justify-center"
            >
              <ChallengeCards {...challenge} showButton={true} />
            </motion.div>
          ))}
        </div>
      </div>

      <div className="-mt-8">
        <RulesFooter />
      </div>
    </div>
  );
}
