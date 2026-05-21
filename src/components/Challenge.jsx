import React from "react";
import { motion } from "framer-motion";
import { useInView } from "react-intersection-observer";
import eventsglow from "../assets/eventsbg.webp";
import mobileglow from "../assets/mobilesideglow.webp";
import desktopline from "../assets/desktopline.webp";
import mobileline from "../assets/mobileline.webp";
import techpathways from "../assets/techpathways.png";
import queenarit from "../assets/queenarit.webp";
import designsyndicate from "../assets/designsyndicate.png";
import impact_drivenresume from "../assets/impact_drivenresume.png";
import positioning from "../assets/positioning.png";
import ChallengeCards from "./ChallengeCards";

export default function Challenge() {
  const challenges = [
    {
      img: designsyndicate,
      title: "Design Syndicate",
      subtext: "A 28-Day Creative Ops Series",
      hostimg: queenarit,
      hostname: "Queen Arit",
      description:
        "A structured 28-day sprint to sharpen your creative workflow, boost consistency, and level up your design execution.",
      link: "https://nas.io/queenaritcircle/challenges/design",
    },
    {
      img: techpathways,
      title: "Tech Pathways",
      subtext: "Discover Where You Belong",
      hostimg: queenarit,
      hostname: "Queen Arit",
      description:
        "A simple guide to help you explore tech roles, match your strengths, and choose the career path that fits you.",
      link: "https://nas.io/queenaritcircle/challenges/pathways",
    },
    {
      img: impact_drivenresume,
      title: "Impact-Driven Resume",
      subtext: "Rewrite For Results",
      hostimg: queenarit,
      hostname: "Queen Arit",
      description:
        "A fast, focused framework that transforms your résumé into a results-centered document employers can’t ignore.",
      link: "https://nas.io/queenaritcircle/challenges/resume",
    },
    {
      img: positioning,
      title: "Positioning: Get Client Ready",
      subtext: "A challenge for freelancers",
      hostimg: queenarit,
      hostname: "Queen Arit",
      description:
        "A 28-day challenge designed to help you define your niche, clarify your value, and position yourself for high-quality clients",
      link: "https://nas.io/queenaritcircle/challenges/positioning ",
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
    <div
      className="antialiased relative overflow-hidden w-full bg-[#0E0E0E] inter 
                 mobile:max-lg:h-full h-[780px] lg:h-[750px] xxm:max-lg:pt-12 lg:pt-10 
                 mobile:max-ssm:pb-60 ssm:max-lg:pb-64 lg:-mb-10 lg:mt-10"
      ref={ref}
    >
      {/* Top Gradient Overlay */}
      <div className="absolute top-0 left-0 w-full h-[229px] bg-gradient-to-b from-[#0E0E0E] to-transparent z-10" />

      {/* Bottom Gradient Overlay */}
      {/* <div className="mobile:max-ssm:hidden absolute bottom-0 left-0 w-full h-[129px] bg-gradient-to-t from-[#0E0E0E] to-transparent z-10" /> */}

      {/* Desktop Glow */}
      <div
        className="mobile:max-lg:hidden absolute top-0 left-0 h-full w-full 
                        bg-no-repeat bg-center bg-cover -translate-y-8 pointer-events-none z-0"
        style={{ backgroundImage: `url(${eventsglow})` }}
      />

      <div
        className="lg:hidden absolute top-0 left-0 h-full w-full 
                        bg-no-repeat bg-center bg-cover pointer-events-none z-0"
        style={{ backgroundImage: `url(${mobileglow})` }}
      />

      <div
        className="mobile:max-ssm:hidden lg:hidden absolute bottom-0 left-0 h-[300px] w-full 
                        bg-no-repeat translate-y-32 mb-14 bg-center bg-cover pointer-events-none z-0"
        style={{ backgroundImage: `url(${desktopline})` }}
      />

      <div
        className="ssm:hidden absolute bottom-0 left-0 h-[250px] w-full 
                        bg-no-repeat translate-y-11 mb-10 bg-center bg-cover pointer-events-none z-0"
        style={{ backgroundImage: `url(${mobileline})` }}
      />

      {/* Animated Cards */}
      <div
        className="mx-[2vw] grid justify-center 
            mobile:max-ssm:grid-cols-1
            ssm:max-mdxl:grid-cols-2 
            mdxl:max-lg:grid-cols-3 
            lg:grid-cols-4 
            mt-8 lg:mt-[90px]
            mobile:max-ssm:gap-6 
            ssm:max-blg:gap-[14px] blg:max-xl:gap-4 xl:gap-5 
            relative z-20"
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
            <ChallengeCards {...challenge} showButton={false} />
          </motion.div>
        ))}
      </div>
    </div>
  );
}
